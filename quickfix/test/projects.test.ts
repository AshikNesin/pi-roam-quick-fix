// One Quick fix for the whole Pi: projects are added to it, each with its own settings, and their captures are one list.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { FIRST_SETTINGS } from "../contract.ts";
import { type AppId, Store } from "../store.ts";
import { type World, world } from "./world.ts";

let w: World;
let token: string;
/** A second repository, and the Coding project made for it. */
let blog: string;
let place: World["project"];
before(async () => {
	w = await world([], { devices: "talk", host: "fix.example.com", onIssue: "save", check: "npm test" });
	token = await w.pair();
	blog = await realpath(await mkdtemp(join(tmpdir(), "quickfix-blog-")));
	execFileSync("git", ["init", "-q", "-b", "main"], { cwd: blog });
	place = await w.asServer(async (ctx) => {
		const by = { kind: "person", person: w.owner.person } as const;
		const input = { workspace: w.pi, name: "Blog", input: { folder: ids.folder(blog) }, by };
		return (await makeWorkspace(await ctx.get(Things, {}), Project, input, ctx)).workspace;
	});
});
after(async () => {
	await w.close();
	await rm(blog, { recursive: true, force: true });
});

const projects = () => w.whole(w.owner, async (held) => held.projects.value);

describe("projects", () => {
	let added: AppId;

	it("adds a Coding project with its folder, and with the choices of one that is there", async () => {
		added = await w.another("Blog", place);
		const project = (await projects()).find(({ id }) => id === added)!;
		assert.deepEqual([project.name, project.workspace], ["Blog", place]);
		const { folder, check, devices, host, onIssue, site } = project.settings;
		// Where the code is comes from the project; how it is checked is its own, and starts empty.
		assert.deepEqual([folder, check, site], [blog, "", ""]);
		assert.deepEqual([devices, host, onIssue], ["talk", "fix.example.com", "save"]);
		assert.deepEqual(
			(await projects()).map(({ name }) => name),
			["Blog", "Shop web"],
		);
	});

	it("keeps each project's settings apart", async () => {
		await w.holding(
			(held, ctx) => held.configure({ ...held.settings.value, check: "make test" }, ctx),
			w.owner,
			added,
		);
		const checks = Object.fromEntries((await projects()).map(({ name, settings }) => [name, settings.check]));
		assert.deepEqual(checks, { Blog: "make test", "Shop web": "npm test" });
		await w.whole(w.owner, async (held, ctx) => {
			const { settings } = held.projects.value.find(({ id }) => id === added)!;
			await held.configure({ project: added, name: "Blog site", settings }, ctx);
		});
		assert.ok((await projects()).some(({ id, name }) => id === added && name === "Blog site"));
	});

	it("lists the captures of every project together, each with its project", async () => {
		assert.equal((await w.send(token, { text: "A typo in the footer", app: added })).status, 201);
		assert.equal((await w.send(token, { text: "The total is off" })).status, 201);
		const all = await w.whole(w.owner, async (held) => held.captures.value);
		assert.deepEqual(
			all.map(({ text, project }) => [text, project]),
			[
				["The total is off", w.app],
				["A typo in the footer", added],
			],
		);
	});

	it("refuses a project that isn't one, and a place that isn't there", async () => {
		const gone = "01a2d1f1-e84a-7006-ba82-b8b860fb4039";
		await assert.rejects(
			w.whole(w.owner, (held, ctx) => held.configure({ project: gone, name: "No", settings: FIRST_SETTINGS }, ctx)),
			/no such project/i,
		);
		await assert.rejects(
			w.whole(w.owner, (held, ctx) => held.add({ workspace: gone as World["project"], name: "No" }, ctx)),
		);
		assert.equal((await projects()).length, 2);
	});

	it("removes a project with its captures, and leaves the others", async () => {
		await w.whole(w.owner, (held, ctx) => held.remove({ project: added }, ctx));
		assert.deepEqual(
			(await projects()).map(({ id }) => id),
			[w.app],
		);
		const left = await w.whole(w.owner, async (held) => held.captures.value.map(({ text }) => text));
		assert.deepEqual(left, ["The total is off"]);
		assert.equal((await w.send(token, { text: "Again", app: added })).status, 404);
	});

	it("names an app from before 0.7.0 after the app it was", async () => {
		// Such a row is kept under its app's id, with no name: here Quick fix's own thing stands in for that app.
		const old = w.page.split("/").pop() as AppId;
		await w.asServer(async (ctx) => {
			const row = { app: old, workspace: w.project, owner: w.owner.person, name: "", settings: FIRST_SETTINGS };
			await (await ctx.get(Store, {})).addApp(
				{ ...row, settings: { ...FIRST_SETTINGS, folder: "~/code/old-shop" } },
				ctx,
			);
		});
		// Until the server starts next, it goes by its folder.
		assert.equal((await projects()).find(({ id }) => id === old)!.name, "old-shop");
		await w.restart();
		for (let i = 0; i < 50 && (await projects()).find(({ id }) => id === old)!.name !== "Quick fix"; i++) {
			await new Promise((resolve) => setTimeout(resolve, 100));
		}
		assert.equal((await projects()).find(({ id }) => id === old)!.name, "Quick fix");
	});
});
