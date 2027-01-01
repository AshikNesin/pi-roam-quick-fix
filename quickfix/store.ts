// The plugin's rows: apps, one-time links, devices (their token's hash only) and captures. Server code of this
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
	lt,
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
import {
	Action,
	type AppKind,
	CaptureKind,
	CaptureState,
	Context,
	FIRST_SETTINGS,
	Devices as MayDevices,
	Settings,
	ShipBy,
} from "./contract.ts";
import { quickfixPlugin } from "./plugin.ts";

export type AppId = IdOf<typeof AppKind>;
export const AppId = str<AppId>();

/** An app: where it lives, whose sessions its fixes are, its settings. */
export const AppRow = obj({ app: AppId, workspace: WorkspaceId, owner: PersonId, settings: Settings });
export type AppRow = Static<typeof AppRow>;

/**
 * A device. `wide`: it sends to every app of this Pi, and `app` is only the one it was connected on, where what names
 * no app goes. One from before 0.5.0 is its own app's alone.
 */
export const DeviceRow = obj({
	id: str(),
	app: AppId,
	name: str(),
	hash: str(),
	pairedAt: EpochMs,
	seenAt: EpochMs,
	wide: union([lit(0), lit(1)]),
});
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
/** The settings 0.2.0 and 0.3.0 stored: all but the web app's address. */
const SecondSettings = obj({
	folder: str({ max: 1_000 }),
	base: str({ max: 200 }),
	setup: str({ max: 2_000 }),
	check: str({ max: 2_000 }),
	instructions: str({ max: 4_000 }),
	host: str({ max: 253 }),
	onIssue: Action,
	onRequest: Action,
	onOther: Action,
	shipBy: ShipBy,
	maxLines: int({ min: 1, max: 10_000 }),
	protect: str({ max: 4_000 }),
	devices: MayDevices,
});
const { site: _site, ...SECOND_SETTINGS } = FIRST_SETTINGS;
export const AppsV2 = evolveTable(AppsV1, (t) =>
	t.json(
		"settings",
		json(SecondSettings, {
			version: 2,
			migrate: (old) => ({ ...SECOND_SETTINGS, ...(old as Static<typeof FirstSettings>) }),
		}),
	),
);
const Apps = evolveTable(AppsV2, (t) =>
	t.json(
		"settings",
		json(Settings, {
			version: 3,
			migrate: (old) => ({ ...FIRST_SETTINGS, ...(old as Static<typeof SecondSettings>) }),
		}),
	),
);
/** Named for the typed codes it held up to 0.3.0. */
const LinksV1 = quickfixPlugin.table("codes", {
	version: 1,
	columns: { hash: str(), app: AppId, name: str(), until: EpochMs },
	key: ["hash"],
	indexes: { by_app: ["app"] },
});
const Links = evolveTable(LinksV1, (t) =>
	t
		.add("origin", str({ default: "" }))
		.add("challenge", str({ default: "" }))
		.add("used", int({ default: 0 }))
		.index("by_challenge", ["challenge", "hash"]),
);
export const DevicesV1 = quickfixPlugin.table("devices", {
	version: 1,
	columns: { id: str(), app: AppId, name: str(), hash: str(), pairedAt: EpochMs, seenAt: EpochMs },
	key: ["id"],
	indexes: { by_app: ["app", "pairedAt"], by_hash: ["hash"] },
});
const Devices = evolveTable(DevicesV1, (t) =>
	t.add("wide", int({ default: 0 })).index("by_wide", ["wide", "pairedAt"]),
);
/** A stored device as code reads it. */
const device = (row: Omit<DeviceRow, "wide"> & { readonly wide: number }): DeviceRow => ({
	...row,
	wide: row.wide === 1 ? 1 : 0,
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

/** A one-time secret an owner made: a link's, or an approved browser's grant. Its hash only. */
const NewLink = obj({
	hash: str(),
	app: AppId,
	/** `""`: whatever opens it names itself. */
	name: str(),
	until: EpochMs,
	/** The one site a browser may use it on; `""`: none, only a sender that is no browser. */
	origin: str(),
	/** A grant's: the hash of the secret the asking browser holds. `""` for a link. */
	challenge: str(),
	/** The web app's address from now on; `""` leaves it. */
	site: str(),
});
/** Why a one-time secret isn't taken. */
const Refused = oneOf("unknown", "used", "expired", "elsewhere");
/** How long a used or old one is kept, to say which it was. */
const KEPT_MS = 24 * 60 * 60_000;

/** Every row and every write. */
export const Store = quickfixPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		apps: queries(AppRow, { one: obj({ app: AppId }), all: obj({}) }),
		/** `ofApp`: the ones that are this app's alone. `wide`: the ones every app has. */
		devices: queries(DeviceRow, { ofApp: obj({ app: AppId }), wide: obj({}) }),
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
		/** Adds a one-time secret; `false` when its browser's request was approved before. */
		addLink: method(NewLink, union([lit(true), lit(false)])),
		/**
		 * Trades a one-time secret for a device of every app, once. `called`: the device's name when the owner gave none.
		 */
		redeem: method(
			obj({ hash: str(), origin: str(), challenge: str(), called: str(), device: str(), token: str() }),
			union([DeviceRow, obj({ refused: Refused })]),
		),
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
		const links = self.table(Links);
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
				{ map: device, reads: ["id", "app", "name", "hash", "pairedAt", "seenAt", "wide"] },
				{
					ofApp: ({ app }: { app: AppId }) =>
						query(Devices)
							.where((row) => and(eq(row.app, app), eq(row.wide, 0)))
							.orderBy((row) => row.pairedAt, "asc"),
					wide: (_all: object) =>
						query(Devices)
							.where((row) => eq(row.wide, 1))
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
					tx.deleteWhere(links, (row) => eq(row.app, app));
					// What every app has stays with the others, at one of them; with none left it goes too.
					const [next] = (await tx.page(apps, query(Apps), 2)).items.filter((row) => row.app !== app);
					const moved = query(Devices).where((row) => and(eq(row.app, app), eq(row.wide, 1)));
					if (next !== undefined) {
						for (const row of (await tx.page(devices, moved, 500)).items) {
							tx.update(devices, { id: row.id }, { app: next.app });
						}
					}
					tx.deleteWhere(devices, (row) =>
						next === undefined ? eq(row.app, app) : and(eq(row.app, app), eq(row.wide, 0)),
					);
					tx.deleteWhere(captures, (row) => eq(row.app, app));
					return null;
				}, ctx),
			addLink: ({ site, ...row }, ctx) =>
				self.tx(async (tx) => {
					const app = await tx.get(apps, { app: row.app });
					if (app === undefined) return false as const;
					if (row.challenge !== "") {
						const same = query(Links).where((old) => eq(old.challenge, row.challenge));
						if ((await tx.page(links, same, 1)).items.length > 0) return false as const;
					} else {
						// One link open per app: a new one ends the one before. A browser's approval stays.
						tx.deleteWhere(links, (old) => and(eq(old.app, row.app), eq(old.challenge, ""), eq(old.used, 0)));
					}
					tx.deleteWhere(links, (old) => lt(old.until, (epochNow() - KEPT_MS) as EpochMs));
					tx.put(links, { ...row, used: 0 });
					if (site !== "") tx.update(apps, { app: row.app }, { settings: { ...app.settings, site } });
					return true as const;
				}, ctx),
			redeem: ({ hash, origin, challenge, called, device: id, token }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(links, { hash });
					// A grant without its browser's secret reads as a wrong one, and is still there for that browser.
					if (row === undefined || row.challenge !== challenge) return { refused: "unknown" as const };
					// A browser always names its site. What names none is no browser, and has no part in an approval.
					if (origin === "" ? row.challenge !== "" : origin !== row.origin)
						return { refused: "elsewhere" as const };
					const now = epochNow();
					if (row.used === 1) return { refused: "used" as const };
					if (row.until < now) return { refused: "expired" as const };
					tx.update(links, { hash }, { used: 1 });
					const name = row.name === "" ? called : row.name;
					const made = { id, app: row.app, name, hash: token, pairedAt: now, seenAt: now, wide: 1 as const };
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
					return device(row);
				}, ctx),
			removeDevice: ({ app, device }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(devices, { id: device });
					// One that every app has is unpaired from any of them, for all.
					if (row !== undefined && (row.app === app || row.wide === 1)) tx.delete(devices, { id: device });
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
