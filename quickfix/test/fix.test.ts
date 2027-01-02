// From a sent capture to a branch that passes the checks, on a real server and a real repository.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT, type EpochMs, epochNow } from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { person } from "@earendil-works/pi-roam/v1/testing";
import { FIRST_SETTINGS } from "../contract.ts";
import { Store } from "../store.ts";
import { git, PNG, reports, shell, type World, world } from "./world.ts";

let w: World | undefined;
afterEach(async () => {
	await w?.close();
	w = undefined;
});

const CHECK = "grep -qx '1,242' price.txt";

describe("a fix", { concurrency: false }, () => {
	it("turns a sent screenshot into a branch with passing checks", async () => {
		w = await world([shell("printf '1,242\\n' > price.txt"), reports("ready", "Prices have a comma."), "Done."], {
			setup: "touch .git-setup-ran && rm .git-setup-ran",
			check: CHECK,
		});
		const token = await w.pair();
		const sent = await w.send(token, {
			kind: "issue",
			text: "Total is missing its comma",
			url: "https://shop.example.com/cart",
			image: new Blob([PNG]),
		});
		assert.equal(sent.status, 201);
		const ready = await w.reaches("ready");
		assert.equal(ready.note, "Prices have a comma.");
		assert.equal(ready.images, 1);
		assert.match(ready.branch, /^quickfix\/total-is-missing-its-comma-/);
		assert.equal(git(w.folder, "show", `${ready.branch}:price.txt`), "1,242");
		// The screenshot is no part of the change, and the repository's own checkout is as it was.
		assert.equal(git(w.folder, "diff", "--name-only", "main", ready.branch), "price.txt");
		assert.equal(git(w.folder, "status", "--porcelain"), "");
		assert.equal(git(w.folder, "rev-parse", "--abbrev-ref", "HEAD"), "main");
		assert.equal((await readFile(join(w.folder, "price.txt"), "utf8")).trim(), "1242");
		// The sender reads where it stands.
		const id = (sent.body.data as { id: string }).id;
		const { body } = await w.call("GET", `/x/io.nesin.quickfix/api/v1/feedback/${id}`, {
			headers: { authorization: `Bearer ${token}` },
		});
		assert.deepEqual(body.data, { id, state: "ready", branch: ready.branch });
	});

	it("sends the agent back with a failed check, and takes its word only once the check passes", async () => {
		w = await world(
			[
				shell("printf '1.242\\n' > price.txt"),
				reports("ready", "Fixed."),
				"Done.",
				shell("printf '1,242\\n' > price.txt"),
				reports("ready", "Fixed now."),
				"Done.",
			],
			{ check: CHECK },
		);
		await w.send(await w.pair(), { text: "Comma" });
		const ready = await w.reaches("ready");
		assert.equal(ready.note, "Fixed now.");
		assert.equal(git(w.folder, "show", `${ready.branch}:price.txt`), "1,242");
	});

	it("needs you after the check failed three times", async () => {
		const once = [reports("ready", "Fixed."), "Done."];
		w = await world([shell("echo wrong > price.txt"), ...once, ...once, ...once], { check: "echo no comma; false" });
		await w.send(await w.pair(), { text: "Comma" });
		assert.match((await w.reaches("needs_you")).note, /still fail[\s\S]*no comma/);
	});

	it("never calls an empty change ready", async () => {
		w = await world([reports("ready", "All good."), "Done."]);
		await w.send(await w.pair(), { text: "Comma" });
		assert.match((await w.reaches("needs_you")).note, /nothing changed/);
	});

	it("reminds an agent that stopped without a report once, then needs you", async () => {
		w = await world(["Which comma?", "Really, which one?"]);
		await w.send(await w.pair(), { text: "Comma" });
		assert.equal((await w.reaches("needs_you")).note, "Really, which one?");
	});

	it("shows an agent's question, and says why a setup failed", async () => {
		w = await world([reports("question", "Comma or space?"), "Waiting."]);
		const token = await w.pair();
		await w.send(token, { text: "Comma" });
		assert.equal((await w.reaches("needs_you")).note, "Comma or space?");
		await w.holding(async (held, ctx) => {
			await held.configure({ ...held.settings.value, setup: "echo no lockfile; exit 3" }, ctx);
		});
		await w.send(token, { text: "Another" });
		assert.match((await w.reaches("failed")).note, /setup command failed\.\nno lockfile/);
	});

	it("starts again on a branch of its own, and cleans up when dismissed", async () => {
		w = await world([shell("sleep 60"), "Done."]);
		await w.send(await w.pair(), { text: "Comma" });
		const first = await started(w);
		const folder = worktreeOf(w, first.branch);
		assert.ok(existsSync(folder));
		await w.holding((held, ctx) => held.dismiss({ capture: first.id }, ctx));
		await w.reaches("dismissed");
		await gone(folder);
		assert.match(git(w.folder, "branch", "--list", first.branch), /quickfix/);
		await w.holding((held, ctx) => held.fix({ capture: first.id }, ctx));
		const second = await w.reaches("working");
		assert.equal(second.id, first.id);
		assert.notEqual(second.branch, first.branch);
	});

	it("goes on after a restart in the middle of a check", async () => {
		w = await world([shell("printf '1,242\\n' > price.txt"), reports("ready", "Comma."), "Done."], {
			check: `touch "$(git rev-parse --git-common-dir)/checking"; sleep 4; ${CHECK}`,
		});
		await w.send(await w.pair(), { text: "Comma" });
		const checking = join(w.folder, ".git/checking");
		for (let i = 0; i < 100 && !existsSync(checking); i++) await sleep(200);
		assert.ok(existsSync(checking));
		await w.restart();
		const done = await w.reaches("ready");
		assert.equal(git(w.folder, "show", `${done.branch}:price.txt`), "1,242");
	});

	it("sends the agent back when a commit hook refuses, and keeps a setup's changes out", async () => {
		w = await world(
			[
				shell("printf 'bad\\n' > note.txt"),
				reports("ready", "Done."),
				"Done.",
				shell("printf 'good\\n' > note.txt"),
				reports("ready", "Done now."),
				"Done.",
			],
			{ setup: "echo changed > price.txt" },
		);
		const hook = join(w.folder, ".git/hooks/pre-commit");
		await writeFile(hook, "#!/bin/sh\n! grep -q bad note.txt || { echo no bad notes; exit 1; }\n", { mode: 0o755 });
		await w.send(await w.pair(), { text: "Add a note" });
		const done = await w.reaches("ready");
		assert.equal(git(w.folder, "show", `${done.branch}:note.txt`), "good");
		assert.equal(git(w.folder, "diff", "--name-only", "main", done.branch), "note.txt");
		assert.match(done.note, /Not checked/);
	});

	it("works on two at once in one repository", async () => {
		w = await world([shell("sleep 60"), "Done."]);
		const token = await w.pair();
		await Promise.all([w.send(token, { text: "One" }), w.send(token, { text: "Two" })]);
		for (let i = 0; i < 60; i++) {
			const states = await w.holding(async (held) => held.captures.value.map(({ session }) => session !== null));
			if (states.every(Boolean)) break;
			await sleep(200);
		}
		const rows = await w.holding(async (held) => held.captures.value);
		assert.deepEqual(
			rows.map(({ state, session }) => [state, session !== null]),
			[
				["working", true],
				["working", true],
			],
		);
	});

	it("stops the agent when its project is removed", async () => {
		w = await world([shell("sleep 60"), "Done."]);
		await w.send(await w.pair(), { text: "Comma" });
		const { session } = await started(w);
		const { app } = w;
		const state = () =>
			w!.asServer(
				async (ctx) => (await (await ctx.get(SessionControl, { session: session! })).answer({}, ctx)).state,
			);
		for (let i = 0; i < 60 && (await state()) !== "working"; i++) await sleep(200);
		assert.equal(await state(), "working");
		await w.whole(w.owner, (held, ctx) => held.remove({ project: app }, ctx));
		assert.deepEqual(await w.whole(w.owner, async (held) => held.projects.value), []);
		for (let i = 0; i < 60 && (await state()) === "working"; i++) await sleep(200);
		assert.equal(await state(), "idle");
	});

	it("runs nothing for someone who doesn't own the Pi any more", async () => {
		w = await world(["Hello."]);
		const token = await w.pair();
		const ann = await person(w.t, { name: "Ann", in: [w.project], role: "admin" }, BACKGROUND_CONTEXT);
		const { app, project: workspace, folder } = w;
		await w.asServer(async (ctx) => {
			const store = await ctx.get(Store, {});
			const settings = { ...FIRST_SETTINGS, folder };
			await store.addApp({ app, workspace, owner: ann.person, name: "Shop web", settings }, ctx);
		});
		await w.send(token, { text: "Comma" });
		assert.match((await w.reaches("failed")).note, /no longer owns this Pi/);
		assert.equal(git(folder, "branch", "--list", "quickfix/*"), "");
	});

	it("stops an agent still at work after two hours", async () => {
		w = await world([shell("sleep 60"), "Done."]);
		await w.send(await w.pair(), { text: "Comma" });
		const { id } = await started(w);
		await w.asServer(async (ctx) => {
			const store = await ctx.get(Store, {});
			// Once it was written to: the start sets the time itself.
			for (let i = 0; i < 100 && (await store.capture({ id }, ctx))?.step !== "agent"; i++) await sleep(100);
			const saidAt = (epochNow() - 2 * 60 * 60_000 - 1) as EpochMs;
			assert.ok(await store.change({ id, run: 1, set: { saidAt } }, ctx));
		});
		assert.match((await w.reaches("needs_you")).note, /two hours/);
	});

	it("says so when the project's sessions have no model", async () => {
		w = await world(["Hello."], {}, { model: false });
		await w.send(await w.pair(), { text: "Comma" });
		assert.match((await w.reaches("failed")).note, /no model/);
	});
});

/** The newest capture once its agent has a session: `working` comes before its folder is made. */
async function started(w: World) {
	for (;;) {
		const capture = await w.reaches("working");
		if (capture.session !== null) return capture;
		await sleep(200);
	}
}

/** The folder git keeps `branch` in, or where it was. */
function worktreeOf(w: World, branch: string): string {
	const lines = git(w.folder, "worktree", "list", "--porcelain").split("\n");
	return lines[lines.indexOf(`branch refs/heads/${branch}`) - 2]?.slice("worktree ".length) ?? "";
}

async function gone(path: string): Promise<void> {
	for (let i = 0; i < 50 && existsSync(path); i++) await sleep(200);
	assert.equal(existsSync(path), false);
}
