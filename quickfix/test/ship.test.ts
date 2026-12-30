// A plan and its approval, answers, and what ships: by whom, how large, and on top of what.
import assert from "node:assert/strict";
import { chmod, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, describe, it } from "node:test";
import type { Capture } from "../contract.ts";
import { git, reports, shell, type World, world } from "./world.ts";

let w: World | undefined;
const PATH = process.env.PATH;
afterEach(async () => {
	process.env.PATH = PATH;
	await w?.close();
	w = undefined;
});

const COMMA = shell("printf '1,242\\n' > price.txt");
const CHECK = "grep -qx '1,242' price.txt";
const fixed = [COMMA, reports("ready", "Prices have a comma."), "Done."];
const ship = (row: Capture) => w!.holding((held, ctx) => held.ship({ capture: row.id }, ctx));
const idOf = (sent: { body: Record<string, unknown> }) => (sent.body.data as { id: string }).id;
/** What the remote's `branch` holds. */
const there = (branch: string, file = "price.txt") => git(w!.remote, "show", `${branch}:${file}`);
/** Somebody else's commit on the remote's main. */
async function elsewhere(file: string, text: string) {
	const other = await mkdtemp(join(tmpdir(), "quickfix-other-"));
	git(other, "clone", "-q", "-b", "main", w!.remote, ".");
	await writeFile(join(other, file), text);
	git(other, "add", "-A");
	git(other, "-c", "user.name=A", "-c", "user.email=a@example.com", "commit", "-q", "-m", `change ${file}`);
	git(other, "push", "-q", "origin", "main");
}

describe("a plan", () => {
	it("changes nothing until it is approved, from the device that sent it", async () => {
		w = await world([reports("plan", "Format prices in one place."), "Waiting.", ...fixed], {
			check: CHECK,
			devices: "talk",
		});
		const token = await w.pair();
		const id = idOf(await w.send(token, { text: "Comma", kind: "feature_request" }));
		const plan = await w.reaches("plan");
		assert.equal(plan.note, "Format prices in one place.");
		assert.equal((await w.recent(token)).captures[0]!.message, "Format prices in one place.");
		assert.equal((await w.says(token, id, { do: "approve" })).status, 200);
		const ready = await w.reaches("ready");
		assert.equal(git(w.folder, "show", `${ready.branch}:price.txt`), "1,242");
		assert.equal(ready.size, "1 file, 2 lines");
		assert.equal((await w.says(token, id, { do: "approve" })).status, 409);
	});

	it("is what an agent that went ahead anyway gets to show", async () => {
		w = await world(fixed, { check: CHECK });
		await w.send(await w.pair(), { text: "Comma", intent: "plan" });
		await w.reaches("plan");
	});
});

describe("an answer", () => {
	it("goes to the same session, and only where devices may talk", async () => {
		w = await world([reports("question", "Comma or space?"), "Waiting.", ...fixed], { check: CHECK });
		const token = await w.pair();
		const id = idOf(await w.send(token, { text: "Comma" }));
		const asked = await w.reaches("needs_you");
		assert.equal("message" in (await w.recent(token)).captures[0]!, false);
		assert.equal((await w.says(token, id, { do: "reply", text: "A comma" })).status, 403);
		await w.holding((held, ctx) => held.configure({ ...held.settings.value, devices: "talk" }, ctx));
		const other = await w.pair("Laptop");
		assert.equal((await w.says(other, id, { do: "reply", text: "A dot" })).status, 404);
		assert.deepEqual((await w.recent(other)).captures, []);
		assert.equal((await w.says(token, id, { do: "ship" })).status, 403);
		assert.equal((await w.says(token, id, { do: "reply", text: "A comma" })).status, 200);
		const ready = await w.reaches("ready");
		assert.equal(ready.session, asked.session);
	});
});

describe("shipping", () => {
	it("puts the change on the newest base, checks it there, and knows the release that has it", async () => {
		w = await world(
			[...fixed, shell("echo more > more.txt"), reports("ready", "Now too."), "Done."],
			{
				check: CHECK,
				shipBy: "base",
				devices: "talk",
			},
			{ remote: true },
		);
		const token = await w.pair();
		await w.send(token, { text: "Comma" });
		const ready = await w.reaches("ready");
		await elsewhere("other.txt", "other\n");
		const before = git(w.remote, "rev-parse", "main");
		await ship(ready);
		await w.reaches("shipped");
		assert.equal(there("main"), "1,242");
		assert.equal(there("main", "other.txt"), "other");
		// The person's own checkout and branch are as they were.
		assert.equal(git(w.folder, "show", "main:price.txt"), "1242");
		const live = async (release: string) => (await w!.recent(token, release)).captures[0]!.live;
		assert.equal(await live(before), false);
		assert.equal(await live(git(w.remote, "rev-parse", "main")), true);
		// Still broken: the same branch goes on, and ships again.
		assert.equal((await w.says(token, ready.id, { do: "reply", text: "Still broken" })).status, 200);
		await ship(await w.reaches("ready"));
		await w.reaches("shipped");
		assert.equal(there("main", "more.txt"), "more");
		assert.equal((await w.says(token, ready.id, { do: "confirm" })).status, 200);
		await w.reaches("confirmed");
	});

	it("goes by itself within the limits", async () => {
		w = await world(fixed, { check: CHECK, onIssue: "ship", shipBy: "branch" }, { remote: true });
		await w.send(await w.pair(), { text: "Comma" });
		const done = await w.reaches("shipped");
		assert.equal(there(done.branch), "1,242");
		assert.equal(there("main"), "1242");
	});

	it("waits for you past a limit, whoever else asks", async () => {
		w = await world(
			fixed,
			{ check: CHECK, onIssue: "ship", shipBy: "base", maxLines: 1, devices: "ship" },
			{ remote: true },
		);
		const token = await w.pair();
		await w.send(token, { text: "Comma" });
		const large = await w.reaches("ready");
		assert.match(large.note, /Not shipped: 1 file, 2 lines, over the limit of 1/);
		await w.holding((held, ctx) =>
			held.configure({ ...held.settings.value, maxLines: 20, protect: "docs\n*PRICE*" }, ctx),
		);
		assert.equal((await w.says(token, large.id, { do: "ship" })).status, 200);
		const touched = await until(async () => {
			const row = await w!.reaches("ready");
			return /price\.txt/.test(row.note) ? row : undefined;
		});
		assert.equal(there("main"), "1242");
		await ship(touched);
		await w.reaches("shipped");
		assert.equal(there("main"), "1,242");
	});

	it("never ships unchecked by itself", async () => {
		w = await world(fixed, { onIssue: "ship", shipBy: "base" }, { remote: true });
		await w.send(await w.pair(), { text: "Comma" });
		assert.match((await w.reaches("ready")).note, /no check command/);
		assert.equal(there("main"), "1242");
	});

	it("sends the agent back with a conflict, and shows you what it made of it", async () => {
		const settle = shell(
			"git rebase refs/quickfix/base/main; printf '1,242\\n' > price.txt; git add -A; GIT_EDITOR=true git rebase --continue",
		);
		w = await world(
			[...fixed, settle, reports("ready", "Settled."), "Done."],
			{ check: CHECK, shipBy: "base" },
			{ remote: true },
		);
		await w.send(await w.pair(), { text: "Comma" });
		const ready = await w.reaches("ready");
		await elsewhere("price.txt", "9999\n");
		await ship(ready);
		const settled = await until(async () => {
			const row = await w!.reaches("ready");
			return row.note === "Settled." ? row : undefined;
		});
		assert.equal(there("main"), "9999");
		assert.equal(settled.size, "1 file, 2 lines");
		await ship(settled);
		await w.reaches("shipped");
		assert.equal(there("main"), "1,242");
	});

	it("keeps commits of yours the remote never got out of it, and says so", async () => {
		w = await world(fixed, { check: CHECK, shipBy: "base" }, { remote: true });
		await writeFile(join(w.folder, "mine.txt"), "not yet\n");
		git(w.folder, "add", "-A");
		git(w.folder, "commit", "-q", "-m", "mine");
		await w.send(await w.pair(), { text: "Comma" });
		await ship(await w.reaches("ready"));
		const kept = await until(async () => {
			const row = await w!.reaches("ready");
			return /Not shipped/.test(row.note) ? row : undefined;
		});
		assert.match(kept.note, /commits that origin doesn't/);
		assert.equal(there("main"), "1242");
	});

	it("opens one pull request, and starts from what the remote has", async () => {
		w = await world(fixed, { check: CHECK }, { remote: true });
		await elsewhere("other.txt", "other\n");
		// GitHub's command, as far as this plugin uses it.
		const bin = await mkdtemp(join(tmpdir(), "quickfix-bin-"));
		const log = join(bin, "log");
		await writeFile(
			join(bin, "gh"),
			`#!/bin/sh\necho "$@" >> ${log}\n[ "$2" = create ] && echo https://github.com/a/b/pull/7\nexit 0\n`,
		);
		await chmod(join(bin, "gh"), 0o755);
		process.env.PATH = `${bin}${delimiter}${PATH}`;
		await w.send(await w.pair(), { text: "Comma" });
		const ready = await w.reaches("ready");
		assert.equal(git(w.folder, "show", `${ready.branch}:other.txt`), "other");
		await ship(ready);
		assert.equal((await w.reaches("shipped")).link, "https://github.com/a/b/pull/7");
		assert.equal(there(ready.branch), "1,242");
		assert.equal(there("main"), "1242");
	});
});

async function until<T>(look: () => Promise<T | undefined>): Promise<T> {
	for (let i = 0; i < 100; i++) {
		const found = await look();
		if (found !== undefined) return found;
		await new Promise((resolve) => setTimeout(resolve, 200));
	}
	throw new Error("it never came");
}
