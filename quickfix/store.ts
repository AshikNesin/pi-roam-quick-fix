// The plugin's rows: apps, one-time pairing codes, devices (their token's hash only) and captures. Server code of this
// plugin only: it checks no caller.
import {
	and,
	arr,
	EpochMs,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	type IdOf,
	inArray,
	int,
	json,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Action, type AppKind, CaptureKind, CaptureState, Context, FIRST_SETTINGS, Settings } from "./contract.ts";
import { quickfixPlugin } from "./plugin.ts";

export type AppId = IdOf<typeof AppKind>;
export const AppId = str<AppId>();

/** An app: where it lives, whose sessions its fixes are, its settings. */
export const AppRow = obj({ app: AppId, workspace: WorkspaceId, owner: PersonId, settings: Settings });
export type AppRow = Static<typeof AppRow>;

export const DeviceRow = obj({ id: str(), app: AppId, name: str(), hash: str(), pairedAt: EpochMs, seenAt: EpochMs });
export type DeviceRow = Static<typeof DeviceRow>;

/** The step the runner is at, for the states it acts on; `none` for the rest. */
export const Step = union([
	lit("none"),
	lit("start"),
	lit("say"),
	lit("agent"),
	lit("check"),
	lit("ship"),
	lit("clean"),
]);
export type Step = Static<typeof Step>;

/** What version 0.1.0 stored of a capture. */
const FIRST_FIELDS = {
	id: str(),
	app: AppId,
	at: EpochMs,
	kind: CaptureKind,
	text: str(),
	context: Context,
	device: str(),
	images: arr(str()),
	state: CaptureState,
	step: Step,
	note: str(),
	branch: str(),
	worktree: str(),
	session: union([SessionId, nul()]),
	/** Which attempt this is: a capture fixed again keeps nothing of the one before. */
	run: int(),
	/** When its last run started (0: never), for the day's limit. */
	startedAt: EpochMs,
	/** When the agent was last written to. */
	saidAt: EpochMs,
	/** The agent's report, until the runner took it. */
	outcome: str(),
	reminded: int(),
	/** Failed checks the agent was sent back with. */
	failures: int(),
};
const ADDED_FIELDS = {
	/** The device that sent it; `""` before 0.2.0. */
	deviceId: str(),
	action: Action,
	/** A plan somebody approved. */
	approved: union([lit(0), lit(1)]),
	/** What a device may read: the agent's words, or the plugin's own on the size of a change. Never a command's output. */
	said: str(),
	/** What a person wants said to the agent, until the runner said it. */
	ask: str(),
	/** Counts the messages from people: names what is said after each, and each round's commits. */
	turn: int(),
	/** Who asked to ship this very change; `""`: nobody. */
	ship: union([lit(""), lit("owner"), lit("device")]),
	/** The commit that passed the check. */
	head: str(),
	size: str(),
	link: str(),
};
const FIELDS = { ...FIRST_FIELDS, ...ADDED_FIELDS };
export const CaptureRow = obj(FIELDS);
export type CaptureRow = Static<typeof CaptureRow>;

/** What the runner and the methods change on a capture. */
const Patch = obj({
	state: opt(CaptureState),
	step: opt(Step),
	note: opt(str()),
	branch: opt(str()),
	worktree: opt(str()),
	session: opt(union([SessionId, nul()])),
	run: opt(int()),
	startedAt: opt(EpochMs),
	saidAt: opt(EpochMs),
	outcome: opt(str()),
	reminded: opt(int()),
	failures: opt(int()),
	action: opt(Action),
	approved: opt(ADDED_FIELDS.approved),
	said: opt(str()),
	ask: opt(str()),
	turn: opt(int()),
	ship: opt(ADDED_FIELDS.ship),
	head: opt(str()),
	size: opt(str()),
	link: opt(str()),
});
export type Patch = Static<typeof Patch>;

/** The settings 0.1.0 stored. Kept as they were: a store may still hold them. */
const FirstAction = oneOf("save", "fix");
const FirstSettings = obj({
	folder: str({ max: 1_000 }),
	base: str({ max: 200 }),
	setup: str({ max: 2_000 }),
	check: str({ max: 2_000 }),
	instructions: str({ max: 4_000 }),
	host: str({ max: 253 }),
	onIssue: FirstAction,
	onRequest: FirstAction,
	onOther: FirstAction,
});
export const AppsV1 = quickfixPlugin.table("apps", {
	version: 1,
	columns: { app: AppId, workspace: WorkspaceId, owner: PersonId, settings: json(FirstSettings, { version: 1 }) },
	key: ["app"],
});
const Apps = evolveTable(AppsV1, (t) =>
	t.json(
		"settings",
		json(Settings, {
			version: 2,
			migrate: (old) => ({ ...FIRST_SETTINGS, ...(old as Static<typeof FirstSettings>) }),
		}),
	),
);
const Codes = quickfixPlugin.table("codes", {
	version: 1,
	columns: { hash: str(), app: AppId, name: str(), until: EpochMs },
	key: ["hash"],
	indexes: { by_app: ["app"] },
});
const Devices = quickfixPlugin.table("devices", {
	version: 1,
	columns: { id: str(), app: AppId, name: str(), hash: str(), pairedAt: EpochMs, seenAt: EpochMs },
	key: ["id"],
	indexes: { by_app: ["app", "pairedAt"], by_hash: ["hash"] },
});
export const CapturesV1 = quickfixPlugin.table("captures", {
	version: 1,
	columns: {
		...FIRST_FIELDS,
		kind: str<CaptureKind>(),
		context: json(Context, { version: 1 }),
		images: json(arr(str()), { version: 1 }),
		state: str<CaptureState>(),
		step: str<Step>(),
		/** `""`: no session yet (an index holds no null). */
		session: str<SessionId | "">(),
	},
	key: ["id"],
	indexes: {
		by_app: ["app", "at"],
		by_step: ["step", "at"],
		by_session: ["session"],
		by_started: ["startedAt"],
	},
});
const Captures = evolveTable(CapturesV1, (t) =>
	t
		.add("deviceId", str({ default: "" }))
		.add("action", str({ default: "fix" }))
		.add("approved", int({ default: 0 }))
		.add("said", str({ default: "" }))
		.add("ask", str({ default: "" }))
		.add("turn", int({ default: 0 }))
		.add("ship", str({ default: "" }))
		.add("head", str({ default: "" }))
		.add("size", str({ default: "" }))
		.add("link", str({ default: "" }))
		.index("by_device", ["deviceId", "at", "id"]),
);

/** Every row and every write. */
export const Store = quickfixPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		apps: queries(AppRow, { one: obj({ app: AppId }), all: obj({}) }),
		devices: queries(DeviceRow, { ofApp: obj({ app: AppId }) }),
		captures: queries(CaptureRow, {
			ofApp: obj({ app: AppId }),
			ofDevice: obj({ device: str() }),
			/** What the runner acts on, oldest first. */
			due: obj({}),
			ofSession: obj({ session: SessionId }),
		}),
		addApp: method(obj({ app: AppId, workspace: WorkspaceId, owner: PersonId })),
		configure: method(obj({ app: AppId, settings: Settings })),
		removeApp: method(obj({ app: AppId })),
		addCode: method(obj({ hash: str(), app: AppId, name: str(), until: EpochMs })),
		/** Trades a code for a device, once; `null` for a wrong, used or old one. */
		redeem: method(obj({ code: str(), device: str(), token: str() }), union([DeviceRow, nul()])),
		/** The device whose token hashes to `hash`, marked seen. */
		deviceOf: method(obj({ hash: str() }), union([DeviceRow, nul()])),
		removeDevice: method(obj({ app: AppId, device: str() })),
		capture: method(obj({ id: str() }), union([CaptureRow, nul()])),
		/** Adds a capture; one already there by its id is answered as it is. */
		add: method(CaptureRow, obj({ added: union([lit(true), lit(false)]), row: CaptureRow })),
		/** Changes a capture while it is in run `run`; answers whether it was. */
		change: method(obj({ id: str(), run: int(), set: Patch }), union([lit(true), lit(false)])),
		/** `change`, only while it is still `state`: two people press once. */
		move: method(obj({ id: str(), run: int(), state: CaptureState, set: Patch }), union([lit(true), lit(false)])),
		/** How many runs started since `since`. */
		startedSince: method(obj({ since: EpochMs }), int()),
		/** How many captures an app got since `since`, counted to 200. */
		sentSince: method(obj({ app: AppId, since: EpochMs }), int()),
	},
});

/** A stored capture as code reads it: no session is `null`. */
const read = (
	row: Omit<CaptureRow, "session" | "action" | "approved" | "ship"> & {
		readonly session: SessionId | "";
		readonly action: string;
		readonly approved: number;
		readonly ship: string;
	},
): CaptureRow => ({
	...row,
	session: row.session === "" ? null : row.session,
	action: row.action as Action,
	approved: row.approved === 1 ? 1 : 0,
	ship: row.ship as CaptureRow["ship"],
});

/** A capture as stored: no session is `""`. */
const written = (row: CaptureRow) => ({ ...row, session: row.session ?? "" }) as const;

/** Serves `Store` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Store, (_params, self) => {
		const apps = self.table(Apps);
		const codes = self.table(Codes);
		const devices = self.table(Devices);
		const captures = self.table(Captures);
		return {
			apps: self.queries(
				apps,
				{ map: (row) => row, reads: ["app", "workspace", "owner", "settings"] },
				{
					one: ({ app }: { app: AppId }) => query(Apps).where((row) => eq(row.app, app)),
					all: (_all: object) => query(Apps),
				},
			),
			devices: self.queries(
				devices,
				{ map: (row) => row, reads: ["id", "app", "name", "hash", "pairedAt", "seenAt"] },
				{
					ofApp: ({ app }: { app: AppId }) =>
						query(Devices)
							.where((row) => eq(row.app, app))
							.orderBy((row) => row.pairedAt, "asc"),
				},
			),
			captures: self.queries(
				captures,
				{ map: read, reads: Object.keys(FIELDS) as (keyof typeof FIELDS)[] },
				{
					ofApp: ({ app }: { app: AppId }) =>
						query(Captures)
							.where((row) => eq(row.app, app))
							.orderBy((row) => row.at, "desc"),
					ofDevice: ({ device }: { device: string }) =>
						query(Captures)
							.where((row) => eq(row.deviceId, device))
							.orderBy((row) => row.at, "desc"),
					due: (_all: object) =>
						query(Captures)
							.where((row) => inArray(row.step, ["start", "say", "agent", "check", "ship", "clean"]))
							.orderBy((row) => row.step, "asc")
							.orderBy((row) => row.at, "asc"),
					ofSession: ({ session }: { session: SessionId }) =>
						query(Captures).where((row) => eq(row.session, session)),
				},
			),
			addApp: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(apps, { ...row, settings: FIRST_SETTINGS });
					return null;
				}, ctx),
			configure: ({ app, settings }, ctx) =>
				self.tx(async (tx) => {
					tx.update(apps, { app }, { settings });
					return null;
				}, ctx),
			removeApp: ({ app }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(apps, { app });
					tx.deleteWhere(codes, (row) => eq(row.app, app));
					tx.deleteWhere(devices, (row) => eq(row.app, app));
					tx.deleteWhere(captures, (row) => eq(row.app, app));
					return null;
				}, ctx),
			addCode: (row, ctx) =>
				self.tx(async (tx) => {
					// One code open per app: a new one ends the one before.
					tx.deleteWhere(codes, (old) => eq(old.app, row.app));
					tx.put(codes, row);
					return null;
				}, ctx),
			redeem: ({ code, device, token }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(codes, { hash: code });
					if (row === undefined) return null;
					tx.delete(codes, { hash: code });
					const now = epochNow();
					if (row.until < now) return null;
					const made = { id: device, app: row.app, name: row.name, hash: token, pairedAt: now, seenAt: now };
					tx.put(devices, made);
					return made;
				}, ctx),
			deviceOf: ({ hash }, ctx) =>
				self.tx(async (tx) => {
					const [row] = (
						await tx.page(
							devices,
							query(Devices).where((one) => eq(one.hash, hash)),
							1,
						)
					).items;
					if (row === undefined) return null;
					const now = epochNow();
					// Once a minute is enough for "last used".
					if (now - row.seenAt > 60_000) tx.update(devices, { id: row.id }, { seenAt: now });
					return row;
				}, ctx),
			removeDevice: ({ app, device }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(devices, (row) => and(eq(row.id, device), eq(row.app, app)));
					return null;
				}, ctx),
			capture: ({ id }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(captures, { id });
					return row === undefined ? null : read(row);
				}, ctx),
			add: (row, ctx) =>
				self.tx(async (tx) => {
					const old = await tx.get(captures, { id: row.id });
					if (old !== undefined) return { added: false as const, row: read(old) };
					tx.put(captures, written(row));
					return { added: true as const, row };
				}, ctx),
			change: ({ id, run, set }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(captures, { id });
					if (row === undefined || row.run !== run) return false as const;
					tx.put(captures, written({ ...read(row), ...set } as CaptureRow));
					return true as const;
				}, ctx),
			move: ({ id, run, state, set }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(captures, { id });
					if (row === undefined || row.run !== run || row.state !== state) return false as const;
					tx.put(captures, written({ ...read(row), ...set } as CaptureRow));
					return true as const;
				}, ctx),
			startedSince: ({ since }, ctx) =>
				self.tx(async (tx) => {
					// Newest first; the day's limit is far below a page.
					const page = await tx.page(
						captures,
						query(Captures).orderBy((row) => row.startedAt, "desc"),
						200,
					);
					return page.items.filter((row) => row.startedAt >= since).length;
				}, ctx),
			sentSince: ({ app, since }, ctx) =>
				self.tx(async (tx) => {
					const newest = query(Captures)
						.where((row) => eq(row.app, app))
						.orderBy((row) => row.at, "desc");
					return (await tx.page(captures, newest, 200)).items.filter((row) => row.at >= since).length;
				}, ctx),
		};
	});
}
