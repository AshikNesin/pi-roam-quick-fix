// The plugin on the server: its rows, what senders reach, the runner, the Pi's one Quick fix with its projects, and the
// agents' reports.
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
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { admitOwner, hashToken, newToken, OwnerAccess, thingServer } from "@earendil-works/pi-roam/v1/server";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { CHALLENGE, Connect, LINK_HASH, LINK_MS, siteAddress, siteOrigin } from "./connect.ts";
import { AppKind, FIRST_SETTINGS, Reports, type Settings, SHOWN } from "./contract.ts";
import { dropImages, serveIntake } from "./intake.ts";
import { messages } from "./messages.ts";
import { approved, confirmed, replied, shipped } from "./moves.ts";
import { type Place, serveRunner } from "./runner.ts";
import { type AppId, type AppRow, type CaptureRow, type Patch, Store, serveStore } from "./store.ts";

/** How long an approval works: the page that asked takes it at once. */
const GRANT_MS = 2 * 60_000;

/** `caller` as an owner of the Pi: an app's commands run as the Pi does, so a project's Admin isn't enough. */
async function ownerOf(caller: Caller, ctx: Ctx<PiRoamPrincipal>): Promise<PersonId> {
	if (caller.kind === "person") {
		const access = await ctx.get(OwnerAccess, { callerKey: callerKeyOf(caller) });
		if (access.owner.value) return caller.person;
	}
	throw forbidden("quickfix: only an owner of this Pi changes Quick fix", { message: messages.message("ownerOnly") });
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

/** A project's name as people read it: one from before 0.7.0 goes by its folder until it is named. */
export const nameOf = ({ name, settings }: Pick<AppRow, "name" | "settings">) =>
	name !== "" ? name : settings.folder.replace(/\/+$/, "").split("/").pop() || "Project";

/**
 * What a new project takes from one that is there: how captures are handled and shipped, what devices may do and the
 * tunnel. Where its code is and how it is checked are its own.
 */
const carried = ({ folder, base, setup, check, instructions, site, ...rest }: Settings) => rest;

const shown = (row: CaptureRow) => ({
	id: row.id,
	project: row.app,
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
		// The one Quick fix, whichever thing of the kind it is held through: an app made before 0.7.0 shows the same.
		implement: ({ caller, self }) => {
			const store = self.get(Store, {});
			const projectOf = async (id: string, ctx: Ctx<PiRoamPrincipal>) => {
				const row = (await store.apps.one.page({ app: id as AppId }, 1, ctx)).items[0];
				if (row === undefined)
					throw invalid("args", "quickfix: no such project", { message: messages.message("noProject") });
				return row;
			};
			const captureOf = async (id: string, ctx: Ctx<PiRoamPrincipal>) => {
				const row = await store.capture({ id }, ctx);
				if (row === null) throw invalid("args", "quickfix: no such capture here");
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
				projects: () =>
					self.derive([self.liveQuery(store.apps.all, {}, { first: 200 })], ([{ rows }]) =>
						rows
							.map((row) => ({
								id: row.app,
								workspace: row.workspace,
								name: nameOf(row),
								settings: row.settings,
							}))
							.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
					),
				devices: () =>
					self.derive([self.liveQuery(store.devices.all, {}, { first: 200 })], ([{ rows }]) =>
						rows.map(({ id, name, pairedAt, seenAt }) => ({ id, name, pairedAt, seenAt })),
					),
				captures: () =>
					self.derive([self.liveQuery(store.captures.all, {}, { first: SHOWN })], ([{ rows }]) => rows.map(shown)),
				add: async ({ workspace, name }, ctx) => {
					const owner = await ownerOf(caller, ctx);
					// The folder the project starts its sessions in, when that is one on a machine: the fixes are made there.
					const { location } = await nearestDefaults(workspace, ctx).catch(() => {
						throw invalid("args", "quickfix: no such project in Coding", {
							message: messages.message("noPlace"),
						});
					});
					const found = location?.kind === "folder" ? String(location.location.folder) : "";
					const folder = /^(\/|~(\/|$))/.test(found) ? found : "";
					const [like] = (await store.apps.all.page({}, 1, ctx)).items;
					const settings = { ...FIRST_SETTINGS, ...(like === undefined ? {} : carried(like.settings)), folder };
					const app = uuidv7() as AppId;
					await store.addApp({ app, workspace, owner, name: name.trim() || "Project", settings }, ctx);
					return { project: app };
				},
				remove: async ({ project }, ctx) => {
					await ownerOf(caller, ctx);
					const { app } = await projectOf(project, ctx);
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
					return store.removeApp({ app }, ctx);
				},
				configure: async ({ project, name, settings }, ctx) => {
					await ownerOf(caller, ctx);
					const { app } = await projectOf(project, ctx);
					return store.configure({ app, name: name.trim() || "Project", settings: checked(settings) }, ctx);
				},
				pair: async ({ project, name, site: typed }, ctx) => {
					await ownerOf(caller, ctx);
					const { app } = await projectOf(project, ctx);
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
					return store.removeDevice({ device }, ctx);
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
	});

	host.serve(
		Connect,
		(_params, _principal, _admitted, self) => {
			const store = self.get(Store, {});
			return {
				apps: async (_all, ctx) => {
					const { items } = await store.apps.all.page({}, 200, ctx);
					return items.map((row) => ({ app: row.app, name: nameOf(row), site: row.settings.site }));
				},
				approve: async ({ app: id, name, origin, challenge }, ctx) => {
					if (siteOrigin(origin) === undefined || !CHALLENGE.test(challenge) || name.trim() === "") {
						throw invalid("args", "quickfix: the request can't be read", {
							message: messages.message("badRequest"),
						});
					}
					const app = (await store.apps.one.page({ app: id as AppId }, 1, ctx)).items[0];
					if (app === undefined) throw invalid("args", "quickfix: this project is gone");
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
