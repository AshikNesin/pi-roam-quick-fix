// Who may send, and what of it is taken: a token names its device, nothing else lets a request in.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, epochNow } from "@earendil-works/pi-roam/v1";
import { person } from "@earendil-works/pi-roam/v1/testing";
import { FIRST_SETTINGS } from "../contract.ts";
import { Store } from "../store.ts";
import { FEEDBACK, PAIR, PNG, type World, world } from "./world.ts";

let w: World;
let token: string;
before(async () => {
	w = await world(["Hi."], { host: "https://fix.example.com/", onIssue: "save" });
	token = await w.pair();
});
after(() => w.close());

const data = (answer: { body: Record<string, unknown> }) => answer.body.data as Record<string, unknown>;
const refusedAs = (answer: { body: Record<string, unknown> }) =>
	(answer.body.error as { code: string } | undefined)?.code;
const count = () => w.holding(async (held) => held.captures.value.length);

describe("pairing", () => {
	it("takes a code once, however it is typed", async () => {
		const { code } = await w.holding((held, ctx) => held.pair({ name: "Laptop" }, ctx));
		const first = await w.call("POST", PAIR, { body: { code: code.toLowerCase().replace("-", " ") } });
		assert.equal(first.status, 201);
		assert.equal(data(first).device, "Laptop");
		const again = await w.call("POST", PAIR, { body: { code } });
		assert.deepEqual([again.status, refusedAs(again)], [403, "FORBIDDEN"]);
	});

	it("keeps no token where it can be read", async () => {
		assert.ok(token.startsWith("qf_"));
		const devices = await w.holding(async (held) => held.devices.value);
		assert.ok(!JSON.stringify(devices).includes(token));
		for (const name of await readdir(w.t.dataDir, { recursive: true, withFileTypes: true })) {
			if (!name.isFile()) continue;
			const bytes = await readFile(join(name.parentPath, name.name)).catch(() => Buffer.alloc(0));
			assert.ok(!bytes.includes(token), `${name.name} holds the token`);
		}
	});

	it("refuses an unpaired device from then on", async () => {
		const lost = await w.pair("Lost phone");
		assert.equal((await w.send(lost, { text: "One", intent: "save" })).status, 201);
		await w.holding(async (held, ctx) => {
			const device = held.devices.value.find(({ name }) => name === "Lost phone")!;
			await held.unpair({ device: device.id }, ctx);
		});
		assert.equal((await w.send(lost, { text: "Two" })).status, 401);
	});

	it("is an owner's alone, like the settings", async () => {
		const ann = await person(w.t, { name: "Ann", in: [w.project], role: "admin" }, context);
		await assert.rejects(
			w.holding((held, ctx) => held.pair({ name: "Ann's" }, ctx), ann),
			/only an owner/i,
		);
		await assert.rejects(
			w.holding((held, ctx) => held.configure({ ...FIRST_SETTINGS, check: "id" }, ctx), ann),
			/only an owner/i,
		);
	});
});

describe("the tunnel", () => {
	it("answers its host name, and no other", async () => {
		assert.equal((await w.send(token, { text: "Through it" }, "fix.example.com")).status, 201);
		assert.notEqual((await w.send(token, { text: "Elsewhere" }, "evil.example.com")).status, 201);
	});

	it("lets a page of another origin send with its token", async () => {
		const origin = "https://shop.example.com";
		const asked = await w.call("OPTIONS", FEEDBACK, { headers: { origin, "access-control-request-method": "POST" } });
		assert.deepEqual([asked.status, asked.headers["access-control-allow-origin"]], [204, "*"]);
		const refused = await w.call("POST", FEEDBACK, { body: new FormData(), headers: { origin } });
		assert.deepEqual([refused.status, refused.headers["access-control-allow-origin"]], [401, "*"]);
		// As a browser marks it: Pi treats such a request apart.
		const marked = await w.call("GET", FEEDBACK, {
			headers: {
				origin,
				authorization: `Bearer ${token}`,
				"sec-fetch-site": "cross-site",
				"sec-fetch-mode": "cors",
				"sec-fetch-dest": "empty",
			},
		});
		assert.deepEqual([marked.status, data(marked).devices], [200, "send"]);
	});
});

describe("sending", () => {
	it("refuses a request with no token or a wrong one, and keeps nothing", async () => {
		const before = await count();
		for (const headers of [{}, { authorization: "Bearer qf_wrong" }, { authorization: `Basic ${token}` }]) {
			const answer = await w.call("POST", FEEDBACK, {
				body: new FormData(),
				headers: headers as Record<string, string>,
			});
			assert.deepEqual([answer.status, refusedAs(answer)], [401, "UNAUTHORIZED"]);
		}
		assert.equal(await count(), before);
	});

	it("takes a retry with the same capture_id once", async () => {
		const before = await count();
		const fields = { text: "Twice", capture_id: "retry-0001" };
		const first = await w.send(token, fields);
		const second = await w.send(token, fields);
		assert.deepEqual([first.status, second.status], [201, 200]);
		assert.equal(data(first).id, data(second).id);
		assert.equal(await count(), before + 1);
	});

	it("does what the app's settings say for its kind", async () => {
		assert.equal(data(await w.send(token, { text: "Remember", kind: "other" })).state, "saved");
	});

	it("refuses what it can't use, with why", async () => {
		const cases: [Record<string, string | Blob>, number][] = [
			[{ text: " " }, 400],
			[{ text: "x".repeat(5_001) }, 400],
			[{ text: "a", kind: "rant" }, 400],
			[{ text: "a", intent: "deploy" }, 400],
			[{ text: "a", capture_id: "../../etc" }, 400],
			// A picture by name only.
			[{ text: "a", image: new File(["<svg onload=alert(1)>"], "a.png", { type: "image/png" }) }, 415],
		];
		for (const [fields, status] of cases) assert.equal((await w.send(token, fields)).status, status);
		const json = await w.call("POST", FEEDBACK, {
			body: { text: "a" },
			headers: { authorization: `Bearer ${token}` },
		});
		assert.equal(json.status, 415);
	});

	it("takes a photo past the server's usual 1 MB, drops a field past its limit", async () => {
		const photo = Buffer.concat([PNG, Buffer.alloc(3 * 1024 * 1024)]);
		const answer = await w.send(token, {
			text: "Big",
			image: new Blob([photo]),
			url: `https://x.dev/${"a".repeat(3_000)}`,
		});
		assert.equal(answer.status, 201);
		const [row] = await w.holding(async (held) => held.captures.value);
		assert.deepEqual([row!.text, row!.images, row!.url], ["Big", 1, ""]);
	});

	it("shows a device no other app's or unknown captures", async () => {
		const answer = await w.call("GET", `${FEEDBACK}/nothing`, { headers: { authorization: `Bearer ${token}` } });
		assert.equal(answer.status, 404);
	});

	it("tells a device where its capture stands, not what the agent said", async () => {
		const { id } = data(await w.send(token, { text: "Where is it?" }));
		const answer = await w.call("GET", `${FEEDBACK}/${id}`, { headers: { authorization: `Bearer ${token}` } });
		assert.deepEqual(data(answer), { id, state: "saved", branch: null });
	});

	it("takes 200 captures a day from an app, no more", async () => {
		await w.asServer(async (ctx) => {
			const store = await ctx.get(Store, {});
			const [row] = (await store.captures.ofApp.page({ app: w.app }, 1, ctx)).items;
			for (let i = 0; i < 200; i++) await store.add({ ...row!, id: `filler-${i}`, at: epochNow() }, ctx);
		});
		const answer = await w.send(token, { text: "One more" });
		assert.deepEqual([answer.status, refusedAs(answer)], [429, "RATE_LIMITED"]);
	});
});
