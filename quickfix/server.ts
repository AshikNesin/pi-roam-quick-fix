// The plugin on the server: its rows, what senders reach, the runner, an app for one person, and the agents' reports.
import {
	allow,
	type Caller,
	type Ctx,
	callerKeyOf,
	constant,
	defineFacet,
	deny,
	type EpochMs,
	epochNow,
	forbidden,
	invalid,
	type PersonId,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { admitOwner, hashToken, newToken, OwnerAccess, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { CHALLENGE, Connect, LINK_HASH, LINK_MS, siteAddress, siteOrigin } from "./connect.ts";
import { AppKind, Reports, type Settings, SHOWN } from "./contract.ts";
import { dropImages, serveIntake } from "./intake.ts";
import { messages } from "./messages.ts";
import { approved, confirmed, replied, shipped } from "./moves.ts";
import { type Place, serveRunner } from "./runner.ts";
import { type AppId, type CaptureRow, type Patch, Store, serveStore } from "./store.ts";

/** How long an approval works: the page that asked takes it at once. */
const GRANT_MS = 2 * 60_000;

/** `caller` as an owner of the Pi: an app's commands run as the Pi does, so a project's Admin isn't enough. */
async function ownerOf(caller: Caller, ctx: Ctx<PiRoamPrincipal>): Promise<PersonId> {
	if (caller.kind === "person") {
		const access = await ctx.get(OwnerAccess, { callerKey: callerKeyOf(caller) });
		if (access.owner.value) return caller.person;
	}
	throw forbidden("quickfix: only an owner of this Pi changes an app", { message: messages.message("ownerOnly") });
}

const badSite = () =>
	invalid("args", "quickfix: the web app's address can't be read", { message: messages.message("badSite") });

/** The settings as kept: trimmed, the host a bare name. */
function checked(settings: Settings): Settings {
	const trimmed = Object.fromEntries(
		Object.entries(settings).map(([key, value]) => [key, typeof value === "string" ? value.trim() : value]),
	) as Settings;
	const host = trimmed.host
		.toLowerCase()
		.replace(/^https?:\/\//, "")
		.replace(/\/.*$/, "");
	if (host !== "" && !/^(?=.{1,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(host)) {
		throw invalid("args", "quickfix: the tunnel's host name can't be read", { message: messages.message("badHost") });
	}
	if (trimmed.folder !== "" && !/^(\/|~(\/|$))/.test(trimmed.folder)) {
		throw invalid("args", "quickfix: the folder is a full path", { message: messages.message("badFolder") });
	}
	if (trimmed.base.startsWith("-")) {
		throw invalid("args", "quickfix: that is no branch name", { message: messages.message("badBase") });
	}
	const site = trimmed.site === "" ? "" : siteAddress(trimmed.site);
	if (site === undefined) throw badSite();
	return { ...trimmed, host, site };
}

const shown = (row: CaptureRow) => ({
	id: row.id,
	at: row.at,
	kind: row.kind,
	text: row.text,
	url: row.context.url ?? "",
	version: row.context.version ?? "",
	device: row.device,
	images: row.images.length,
	state: row.state,
	note: row.note,
	branch: row.branch,
	size: row.size,
	link: row.link,
	session: row.session,
});

export default defineFacet((host) => {
	/** What hooks without a `self` need of the running server: the runner sets it as it starts. */
	const place: Place = { dataDir: "", stop: async () => {}, live: async () => false };
	serveStore(host);
	serveIntake(host, place);
	serveRunner(host, place);

	thingServer(host, AppKind, {
		implement: ({ thing, caller, self }) => {
			const app = thing as AppId;
			const store = self.get(Store, {});
			const captureOf = async (id: string, ctx: Ctx<PiRoamPrincipal>) => {
				const row = await store.capture({ id }, ctx);
				if (row === null || row.app !== app) throw invalid("args", "quickfix: no such capture here");
				return row;
			};
			const act = async (id: string, what: (row: CaptureRow) => Patch | undefined, ctx: Ctx<PiRoamPrincipal>) => {
				await ownerOf(caller, ctx);
				const row = await captureOf(id, ctx);
				const set = what(row);
				if (set === undefined || !(await store.move({ id: row.id, run: row.run, state: row.state, set }, ctx))) {
					throw invalid("args", "quickfix: the capture moved on", { message: messages.message("movedOn") });
				}
				return null;
			};
			return {
				settings: () =>
					self.derive([self.liveQuery(store.apps.one, { app }, { first: 1 })], ([{ rows }]) => {
						const [row] = rows;
						if (row === undefined) throw invalid("args", "quickfix: this app is gone");
						return row.settings;
					}),
				devices: () =>
					self.derive(
						[
							self.liveQuery(store.devices.ofApp, { app }, { first: 200 }),
							self.liveQuery(store.devices.wide, {}, { first: 200 }),
						],
						([own, wide]) =>
							[...own.rows, ...wide.rows]
								.sort((a, b) => a.pairedAt - b.pairedAt)
								.map(({ id, name, pairedAt, seenAt }) => ({ id, name, pairedAt, seenAt })),
					),
				captures: () =>
					self.derive([self.liveQuery(store.captures.ofApp, { app }, { first: SHOWN })], ([{ rows }]) =>
						rows.map(shown),
					),
				configure: async (settings, ctx) => {
					await ownerOf(caller, ctx);
					return store.configure({ app, settings: checked(settings) }, ctx);
				},
				pair: async ({ name, site: typed }, ctx) => {
					await ownerOf(caller, ctx);
					const site = typed.trim() === "" ? "" : siteAddress(typed);
					if (site === undefined) throw badSite();
					// 128 bits: plenty for ten minutes, and a shorter link is a QR code easier to scan.
					const secret = newToken(16);
					const until = (epochNow() + LINK_MS) as EpochMs;
					const origin = site === "" ? "" : new URL(site).origin;
					const row = { hash: hashToken(secret), app, name: name.trim(), until, origin, challenge: "", site };
					await store.addLink(row, ctx);
					return { link: `${site}${LINK_HASH}${secret}`, until };
				},
				unpair: async ({ device }, ctx) => {
					await ownerOf(caller, ctx);
					return store.removeDevice({ app, device }, ctx);
				},
				fix: async ({ capture }, ctx) => {
					await ownerOf(caller, ctx);
					const row = await captureOf(capture, ctx);
					if (row.step !== "none" && row.step !== "clean") return null; // under way
					await store.change(
						{
							id: row.id,
							run: row.run,
							set: {
								state: "queued",
								step: "start",
								// A first run keeps its number; the next gets a branch and a session of its own.
								run: row.startedAt === 0 ? row.run : row.run + 1,
								note: "",
								branch: "",
								worktree: "",
								session: null,
								startedAt: 0 as EpochMs,
								outcome: "",
								reminded: 0,
								failures: 0,
								// A saved one, planned, is approved; one to ship keeps to its limits.
								action: row.action === "save" ? "fix" : row.action,
								approved: 0,
								said: "",
								ask: "",
								ship: "",
								head: "",
								size: "",
								link: "",
							},
						},
						ctx,
					);
					return null;
				},
				reply: ({ capture, text }, ctx) => act(capture, (row) => replied(row, text), ctx),
				approve: ({ capture }, ctx) => act(capture, approved, ctx),
				ship: ({ capture }, ctx) => act(capture, (row) => shipped(row, "owner"), ctx),
				confirm: ({ capture }, ctx) => act(capture, confirmed, ctx),
				dismiss: async ({ capture }, ctx) => {
					await ownerOf(caller, ctx);
					const row = await captureOf(capture, ctx);
					// A new run number: whatever step is under way ends without a word.
					await store.change(
						{
							id: row.id,
							run: row.run,
							set: { state: "dismissed", step: row.worktree === "" ? "none" : "clean", run: row.run + 1 },
						},
						ctx,
					);
					await place.stop(row, ctx);
					return null;
				},
			};
		},
		making: async ({ thing, workspace, by }, ctx) => {
			if (by.kind !== "person" || by.person === undefined) {
				throw forbidden("quickfix: a person adds an app", { message: messages.message("ownerOnly") });
			}
			const owner = await ownerOf({ kind: "person", person: by.person }, ctx);
			await (await ctx.get(Store, {})).addApp({ app: thing as AppId, workspace, owner }, ctx);
		},
		deleted: async (thing, ctx) => {
			const store = await ctx.get(Store, {});
			const app = thing as AppId;
			// Their agents and images first: once the rows are gone nothing names them.
			let after: string | undefined;
			do {
				const page = await store.captures.ofApp.page({ app }, 500, ctx, after === undefined ? {} : { after });
				await Promise.all(
					page.items.map(async (row) => {
						await place.stop(row, ctx);
						await dropImages(place.dataDir, row.id);
					}),
				);
				after = page.next ?? undefined;
			} while (after !== undefined);
			await store.removeApp({ app }, ctx);
		},
	});

	host.serve(
		Connect,
		(_params, _principal, _admitted, self) => {
			const store = self.get(Store, {});
			const things = self.get(Things, {});
			return {
				apps: async (_all, ctx) => {
					const { items } = await store.apps.all.page({}, 200, ctx);
					return Promise.all(
						items.map(async ({ app, settings }) => ({
							app,
							name: (await things.nameOf({ thing: app }, ctx)) ?? "",
							site: settings.site,
						})),
					);
				},
				approve: async ({ app: id, name, origin, challenge }, ctx) => {
					if (siteOrigin(origin) === undefined || !CHALLENGE.test(challenge) || name.trim() === "") {
						throw invalid("args", "quickfix: the request can't be read", {
							message: messages.message("badRequest"),
						});
					}
					const app = (await store.apps.one.page({ app: id as AppId }, 1, ctx)).items[0];
					if (app === undefined) throw invalid("args", "quickfix: this app is gone");
					const { site } = app.settings;
					const grant = newToken();
					const until = (epochNow() + GRANT_MS) as EpochMs;
					const added = await store.addLink(
						{
							hash: hashToken(grant),
							app: app.app,
							name: name.trim(),
							until,
							origin,
							challenge,
							// The first site is the app's, until its owner says otherwise.
							site: site === "" ? `${origin}/` : "",
						},
						ctx,
					);
					if (!added) {
						throw invalid("args", "quickfix: approved before", { message: messages.message("approvedBefore") });
					}
					// Never an address from the request: a path chosen by whoever asked could lead on to another site.
					return { grant, back: site !== "" && new URL(site).origin === origin ? site : `${origin}/` };
				},
			};
		},
		{ admit: admitOwner },
	);

	host.serve(
		Reports,
		(_params, principal, _admitted, self) => {
			const store = self.get(Store, {});
			return {
				report: async ({ outcome, summary }, ctx) => {
					if (principal?.kind !== "worker") throw forbidden("quickfix: only a session's agent reports");
					const row = (await store.captures.ofSession.page({ session: principal.session }, 1, ctx)).items[0];
					if (row === undefined || row.state === "dismissed" || row.state === "confirmed") {
						throw invalid("args", "quickfix: this session works on no capture");
					}
					// Also after it stopped: the person answered in the session, and the agent went on.
					const again = row.step === "none";
					await store.change(
						{
							id: row.id,
							run: row.run,
							set: {
								outcome,
								note: summary,
								said: summary,
								...(again
									? {
											state: "working",
											step: "agent",
											saidAt: epochNow(),
											failures: 0,
											reminded: 0,
											turn: row.turn + 1,
										}
									: {}),
							},
						},
						ctx,
					);
					return { taken: outcome === "ready" ? "Taken. The checks run once you stop." : "Taken. Stop here." };
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal?.kind === "worker" ? allow({}) : deny("quickfix: only a session's agent reports")),
		},
	);
});
