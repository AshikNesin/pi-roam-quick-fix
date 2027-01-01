// Who may send, and what of it is taken: a token names its device, nothing else lets a request in.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type EpochMs, epochNow } from "@earendil-works/pi-roam/v1";
import { hashToken } from "@earendil-works/pi-roam/v1/server";
import { person } from "@earendil-works/pi-roam/v1/testing";
import { FIRST_SETTINGS, type Settings } from "../contract.ts";
import { keptOut } from "../intake.ts";
import { Store } from "../store.ts";
import { type Answer, CONNECT, FEEDBACK, PNG, type World, world } from "./world.ts";

const SHOP = "https://shop.example.com";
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
const refusal = (answer: Answer) => {
	const { code, message } = answer.body.error as { code: string; message: string };
	return `${answer.status} ${code} ${message}`;
};
/** A one-time secret whose time is over. */
const old = (secret: string, challenge: string) =>
	w.asServer(async (ctx) => {
		const row = { hash: hashToken(secret), app: w.app, name: "", until: (epochNow() - 1) as EpochMs, site: "" };
		await (await ctx.get(Store, {})).addLink({ ...row, origin: SHOP, challenge }, ctx);
	});
const count = () => w.holding(async (held) => held.captures.value.length);

describe("pairing", () => {
	it("trades a link once, as curl sends it", async () => {
		const { link } = await w.holding((held, ctx) => held.pair({ name: "Laptop", site: SHOP }, ctx));
		assert.match(link, /^https:\/\/shop\.example\.com\/#quickfix=[\w-]{22}$/);
		const first = await w.call("POST", CONNECT, { body: { link } });
		assert.equal(first.status, 201);
		assert.equal(data(first).device, "Laptop");
		assert.match(refusal(await w.call("POST", CONNECT, { body: { link } })), /^403 FORBIDDEN .*used already/);
	});

	it("takes a link only on its own site, and names the browser itself", async () => {
		const { link } = await w.holding((held, ctx) => held.pair({ name: "", site: "shop.example.com/cart" }, ctx));
		assert.ok(link.startsWith(`${SHOP}/cart#quickfix=`));
		const agent = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) Version/26.0 Mobile/15E148 Safari/604.1";
		const open = (origin: string) =>
			w.call("POST", CONNECT, { body: { link }, headers: { origin, "user-agent": agent } });
		for (const origin of ["https://evil.example.com", "http://shop.example.com", "null"]) {
			assert.match(refusal(await open(origin)), /^403 FORBIDDEN .*another site/);
		}
		const taken = await open(SHOP);
		assert.deepEqual([taken.status, data(taken).device], [201, "Safari on iPhone"]);
	});

	it("ends a link with a newer one and after its time", async () => {
		const make = () => w.holding((held, ctx) => held.pair({ name: "", site: SHOP }, ctx));
		const first = await make();
		const second = await make();
		assert.match(refusal(await w.call("POST", CONNECT, { body: { link: first.link } })), /^403 .*any more/);
		assert.ok(second.until - Date.now() <= 10 * 60_000);
		await old("late", "");
		assert.match(refusal(await w.call("POST", CONNECT, { body: { link: "late" } })), /^403 .*too old/);
	});

	it("refuses an address no browser opens as a page", async () => {
		for (const site of [
			"javascript:alert(1)",
			"javascript://shop.example.com/%0aalert(1)",
			"data:text/html,x",
			"https://a:b@c.de",
		]) {
			await assert.rejects(
				w.holding((held, ctx) => held.pair({ name: "", site }, ctx)),
				/address can't be read/,
			);
		}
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
			w.holding((held, ctx) => held.pair({ name: "Ann's", site: "" }, ctx), ann),
			/only an owner/i,
		);
		await assert.rejects(
			w.holding((held, ctx) => held.configure({ ...FIRST_SETTINGS, check: "id" }, ctx), ann),
			/only an owner/i,
		);
	});
});

describe("an approval", () => {
	const browser = () => {
		const verifier = randomBytes(24).toString("hex");
		return { verifier, challenge: createHash("sha256").update(verifier).digest("hex") };
	};
	const trade = (body: object, origin?: string) =>
		w.call("POST", CONNECT, { body, headers: origin === undefined ? {} : { origin } });
	const devices = () => w.holding(async (held) => held.devices.value.length);

	it("lets in the browser that asked, on the site it asked from, once", async () => {
		const { verifier, challenge } = browser();
		const { grant, back } = await w.approve(SHOP, challenge);
		assert.equal(new URL(back).origin, SHOP);
		const made = await trade({ grant, verifier }, SHOP);
		assert.deepEqual([made.status, data(made).device], [201, "Chrome on Mac"]);
		assert.equal((await w.send(String(data(made).token), { text: "Hi", intent: "save" })).status, 201);
		assert.match(refusal(await trade({ grant, verifier }, SHOP)), /^403 .*used already/);
		await assert.rejects(w.approve(SHOP, challenge), /approved before/i);
	});

	it("is worth nothing to a stranger who sent the owner their link", async () => {
		// The stranger asked from the shop's public page. The owner approved, so the grant came to the shop in the owner's
		// browser: the stranger holds the secret and no grant, the owner's browser the grant and no secret.
		const stranger = browser();
		const { grant } = await w.approve(SHOP, stranger.challenge);
		const before = await devices();
		for (const body of [
			{ grant },
			{ link: `${SHOP}/#quickfix=${grant}` },
			{ grant, verifier: browser().verifier },
			{ grant: stranger.challenge, verifier: stranger.verifier },
			{ grant: stranger.verifier, verifier: stranger.verifier },
		]) {
			assert.match(refusal(await trade(body, SHOP)), /^403 /);
		}
		assert.equal(await devices(), before);
	});

	it("is refused on another site, by no browser, and after its time", async () => {
		const { verifier, challenge } = browser();
		const { grant } = await w.approve(SHOP, challenge);
		assert.match(refusal(await trade({ grant, verifier }, "https://evil.example.com")), /^403 .*another site/);
		assert.match(refusal(await trade({ grant, verifier })), /^403 .*another site/);
		const late = browser();
		await old("late grant", late.challenge);
		assert.match(refusal(await trade({ grant: "late grant", verifier: late.verifier }, SHOP)), /^403 .*too old/);
	});

	it("takes no address but a web page's origin", async () => {
		for (const origin of [
			"javascript:alert(1)",
			"https://shop.example.com/redirect",
			"null",
			"https://a@b.de",
			"file://",
		]) {
			await assert.rejects(w.approve(origin, browser().challenge), /can't be read/);
		}
	});

	it("is an owner's alone", async () => {
		const ben = await person(w.t, { name: "Ben", in: [w.project], role: "admin" }, context);
		await assert.rejects(w.approve(SHOP, browser().challenge, ben));
	});

	it("keeps nothing of who asks, and is no reason to end a link", async () => {
		const { link } = await w.holding((held, ctx) => held.pair({ name: "", site: SHOP }, ctx));
		const asked = await w.call("GET", CONNECT, { headers: { origin: "https://evil.example.com" } });
		const page = `http://127.0.0.1:${w.t.port}/?modal=io.nesin.quickfix.connect`;
		assert.deepEqual(data(asked), { page, apps: true });
		await Promise.all(Array.from({ length: 50 }, () => trade({ grant: "x", verifier: "y" }, SHOP)));
		await w.approve(SHOP, browser().challenge);
		assert.equal((await trade({ link }, SHOP)).status, 201);
	});

	it("is at Pi Roam's own address when asked through the tunnel", async () => {
		const asked = await w.call("GET", CONNECT, { host: "fix.example.com" });
		assert.match(String(data(asked).page), /^http:\/\/127\.0\.0\.1:\d+\/\?modal=/);
	});
});

describe("several apps", () => {
	let admin: World["app"];
	before(async () => {
		admin = await w.another("Shop admin");
	});
	const trade = (body: object) => w.call("POST", CONNECT, { body, headers: { origin: SHOP } });
	const sent = async () => [await count(), (await w.captures(admin)).items.length];
	const reads = (which: string, by = token) =>
		w.call("GET", `${FEEDBACK}${which}`, { headers: { authorization: `Bearer ${by}` } });
	const texts = (answer: Answer) => (data(answer).captures as { text: string }[]).map(({ text }) => text);

	it("sends with one connection to the app each request names", async () => {
		const before = await sent();
		const other = await w.send(token, { text: "The users table is empty", intent: "save", app: admin });
		assert.equal(other.status, 201);
		assert.equal((await w.send(token, { text: "The total is off", intent: "save", app: w.app })).status, 201);
		// What names no app goes to the one the device was connected on.
		assert.equal((await w.send(token, { text: "Still off", intent: "save" })).status, 201);
		assert.deepEqual(await sent(), [before[0]! + 2, before[1]! + 1]);
		// Each app's page reads its own.
		assert.deepEqual(texts(await reads(`?app=${admin}`)), ["The users table is empty"]);
		assert.ok(!texts(await reads(`?app=${w.app}`)).includes("The users table is empty"));
		assert.equal((await reads(`/${String(data(other).id)}`)).status, 200);
	});

	it("lets a device do in each app what that app's settings say", async () => {
		const talk = (held: { settings: { value: Settings } }) => ({ ...held.settings.value, devices: "talk" as const });
		await w.holding((held, ctx) => held.configure(talk(held), ctx), w.owner, w.project, admin);
		assert.equal(data(await reads(`?app=${admin}`)).devices, "talk");
		assert.equal(data(await reads(`?app=${w.app}`)).devices, "send");
	});

	it("refuses an app this Pi doesn't have, and what is no id", async () => {
		const gone = "01a2d1f1-e84a-7006-ba82-b8b860fb4039";
		assert.match(refusal(await w.send(token, { text: "Hi", app: gone })), /^404 NOT_FOUND /);
		assert.match(refusal(await reads("?app=not%20an%20id")), /^400 VALIDATION_ERROR /);
	});

	it("shows a connected device on every app, and unpairs it from any", async () => {
		const names = (of: World["app"]) =>
			w.holding(async (held) => held.devices.value.map(({ name }) => name), w.owner, w.project, of);
		// Made on the admin's page, and opened wherever.
		const { link } = await w.holding(
			(held, ctx) => held.pair({ name: "Tablet", site: SHOP }, ctx),
			w.owner,
			w.project,
			admin,
		);
		const theirs = String(data(await trade({ link })).token);
		assert.equal((await w.send(theirs, { text: "From the shop", intent: "save", app: w.app })).status, 201);
		assert.ok((await names(w.app)).includes("Tablet") && (await names(admin)).includes("Tablet"));
		const { id } = (await w.holding(async (held) => held.devices.value)).find(({ name }) => name === "Tablet")!;
		await w.holding((held, ctx) => held.unpair({ device: id }, ctx));
		assert.ok(!(await names(admin)).includes("Tablet"));
		assert.equal(refusedAs(await w.send(theirs, { text: "Again", app: admin })), "UNAUTHORIZED");
	});

	it("keeps a device from before 0.5.0 to the app it was paired with", () => {
		const old = { app: w.app, wide: 0 } as const;
		assert.deepEqual(
			[keptOut(old, admin), keptOut(old, w.app), keptOut(old, ""), keptOut({ ...old, wide: 1 }, admin)],
			[true, false, false, false],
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
