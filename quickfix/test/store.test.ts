// What 0.1.0 and 0.3.0 stored is read by this version.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	Server,
	sqliteBackend,
	str,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { FIRST_SETTINGS } from "../contract.ts";
import { quickfixPlugin } from "../plugin.ts";
import { type AppId, AppsV1, AppsV2, CapturesV1, DevicesV1 as Devices, Store, serveStore } from "../store.ts";

const app = "app-1" as AppId;
const settings = {
	folder: "~/code/shop",
	base: "",
	setup: "",
	check: "pnpm test",
	instructions: "",
	host: "",
	onIssue: "fix",
	onRequest: "save",
	onOther: "save",
} as const;
const capture = {
	id: "capture-1",
	app,
	at: 1,
	kind: "issue",
	text: "Comma",
	context: { url: "https://shop.example.com/cart" },
	device: "Phone",
	images: ["1.png"],
	state: "ready",
	step: "none",
	note: "Done.",
	branch: "quickfix/comma",
	worktree: "/w",
	session: "",
	run: 1,
	startedAt: 1,
	saidAt: 1,
	outcome: "ready",
	reminded: 0,
	failures: 0,
} as const;

const OldStore = quickfixPlugin.local("store", {
	version: 1,
	params: {},
	members: { fill: method(obj({ app: str() })) },
});
const old = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const apps = self.table(AppsV1);
		const captures = self.table(CapturesV1);
		return {
			fill: (_app, ctx) =>
				self.tx(async (tx) => {
					tx.put(apps, { app, workspace: "w", owner: "p", settings } as never);
					tx.put(captures, capture as never);
					return null;
				}, ctx),
		};
	});
});

async function on(path: string, facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: "quickfix", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}

it("keeps 0.1.0's apps and captures, and gives devices no more than they had", async () => {
	const folder = await mkdtemp(join(tmpdir(), "quickfix-store-"));
	const path = join(folder, "store.db");
	try {
		await on(path, old, async (host) => void (await (await host.get(OldStore, {}, context)).fill({ app }, context)));
		await on(
			path,
			defineFacet((host) => serveStore(host)),
			async (host) => {
				const store = await host.get(Store, {}, context);
				const [row] = (await store.apps.one.page({ app }, 1, context)).items;
				assert.deepEqual(row!.settings, { ...FIRST_SETTINGS, ...settings });
				assert.equal(row!.settings.devices, "send");
				const kept = await store.capture({ id: "capture-1" }, context);
				assert.equal(kept!.session, null);
				assert.deepEqual(
					[kept!.text, kept!.state, kept!.action, kept!.deviceId, kept!.ship],
					["Comma", "ready", "fix", "", ""],
				);
			},
		);
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});

it("keeps 0.3.0's settings and the browsers that are paired", async () => {
	const folder = await mkdtemp(join(tmpdir(), "quickfix-store-"));
	const path = join(folder, "store.db");
	const { site: _site, ...before } = { ...FIRST_SETTINGS, ...settings, devices: "ship" as const };
	const device = { id: "device-1", app, name: "Chrome", hash: "hash-1", pairedAt: 1, seenAt: 1 };
	const filled = defineFacet((host) => {
		host.serve(OldStore, (_params, self) => {
			const apps = self.table(AppsV2);
			const devices = self.table(Devices);
			return {
				fill: (_app, ctx) =>
					self.tx(async (tx) => {
						tx.put(apps, { app, workspace: "w", owner: "p", settings: before } as never);
						tx.put(devices, device as never);
						return null;
					}, ctx),
			};
		});
	});
	try {
		await on(path, filled, async (host) => {
			await (await host.get(OldStore, {}, context)).fill({ app }, context);
		});
		await on(
			path,
			defineFacet((host) => serveStore(host)),
			async (host) => {
				const store = await host.get(Store, {}, context);
				const [row] = (await store.apps.one.page({ app }, 1, context)).items;
				assert.deepEqual(row!.settings, { ...before, site: "" });
				// Still its own app's alone: nobody approved it for the others.
				const kept = await store.deviceOf({ hash: "hash-1" }, context);
				assert.deepEqual([kept?.name, kept?.wide], ["Chrome", 0]);
				assert.equal((await store.devices.ofApp.page({ app }, 5, context)).items.length, 1);
				assert.equal((await store.devices.wide.page({}, 5, context)).items.length, 0);
			},
		);
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});
