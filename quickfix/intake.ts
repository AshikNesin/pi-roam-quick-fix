// What senders reach: the in-app sheet's script to download, connecting, sending a capture, asking how it stands, answering its agent.
// The token names the device and its app; what a device may do is the app's setting, and nothing in a message widens it. The fields and answers are FeedbackBee's, so its SDKs send here.
// A device is connected once, for every app of the Pi. A sender names the app it means (a web app's tag does, with `data-app`); what names none goes to the app the device was connected on.
// A device from before 0.5.0 is its own app's alone: naming another with it is refused, never sent on to the wrong repository.
import { createHash } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
	type Ctx,
	contribute,
	epochNow,
	type FacetHost,
	type JsonValue,
	type PiRoamPrincipal,
	reportError,
	SIGN_IN_STORAGE,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import {
	Http,
	type HttpRequest,
	type HttpResponse,
	hashToken,
	newToken,
	PageHeadScripts,
	PublicAddresses,
	ServerRuntime,
} from "@earendil-works/pi-roam/v1/server";
import { APP, browserName, ConnectRoute, LINK_HASH, LINK_MS } from "./connect.ts";
import type { Action, CaptureKind, Context, Settings } from "./contract.ts";
import { approved, confirmed, replied, shipped } from "./moves.ts";
import { quickfixPlugin } from "./plugin.ts";
import type { Place } from "./runner.ts";
import { type AppId, type CaptureRow, type DeviceRow, Store } from "./store.ts";
import { WIDGET } from "./widget.ts";

const MIB = 1024 * 1024;
const TEXT_MAX = 5_000;
const IMAGES_MAX = 5;
const IMAGE_MAX = 10 * MIB;
/** Five full images and their text. */
const BODY_MAX = IMAGES_MAX * IMAGE_MAX + MIB;
/** A field past its limit is dropped, never the capture with it. */
const CONTEXT_MAX = { url: 2_000, version: 100, os: 100, element: 4_000, diagnostics: 32_000 } as const;
/** A device's sends; an app's captures in a day. A lost token fills no disk. */
const SENDS_A_MINUTE = 60;
/** What a sheet that is open asks, with room for a few tabs. */
const READS_A_MINUTE = 240;
/** The captures a device reads back. */
const RECENT = 20;
const A_DAY = 200;
const DAY_MS = 24 * 60 * 60_000;

/** What senders on any page may read; the token is in a header, so no cookie is ever asked for. */
const CORS = {
	"Access-Control-Allow-Origin": "*",
	"Access-Control-Allow-Headers": "Authorization, Content-Type",
	"Access-Control-Allow-Methods": "GET, POST, OPTIONS",
	"Access-Control-Max-Age": "86400",
	"Cache-Control": "no-store",
} as const;

/** A refusal with FeedbackBee's shape. */
class Refusal extends Error {
	readonly status: number;
	readonly code: string;

	constructor(status: number, code: string, message: string) {
		super(message);
		this.status = status;
		this.code = code;
	}
}

const answer = (status: number, data: JsonValue): HttpResponse => ({
	kind: "json",
	status,
	headers: CORS,
	value: { success: true, data },
});

/** At most `most` calls a minute. */
function limiter(most: number) {
	let since = 0;
	let count = 0;
	return () => {
		const now = Date.now();
		if (now - since > 60_000) {
			since = now;
			count = 0;
		}
		count += 1;
		if (count > most) throw new Refusal(429, "RATE_LIMITED", "Too many requests. Try again in a minute.");
	};
}

/** Why a one-time secret wasn't taken, to whoever holds it. */
const REFUSED = {
	unknown: "That link isn't one of this Pi's any more. Make a new one.",
	used: "That link was used already. Make a new one.",
	expired: "That link is too old. Make a new one.",
	elsewhere: "That link is for another site.",
} as const;

/** The refusal of a token that is one app's alone, for another: the sheet then asks to be connected anew. */
const WRONG_APP = "WRONG_APP";

/** Whether `device` may not send to the app a request names (`""`: none): one from before 0.5.0 reaches its own alone. */
export const keptOut = (device: Pick<DeviceRow, "app" | "wide">, named: string): boolean =>
	named !== "" && named !== device.app && device.wide === 0;

/** An image's extension by its first bytes; what the sender calls it doesn't count. */
export function imageType(bytes: Uint8Array): "png" | "jpg" | "webp" | undefined {
	const at = (offset: number, text: string) =>
		Buffer.from(bytes.subarray(offset, offset + text.length)).toString("latin1") === text;
	if (at(0, "\x89PNG\r\n\x1a\n")) return "png";
	if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
	if (at(0, "RIFF") && at(8, "WEBP")) return "webp";
	return undefined;
}

async function formOf(request: HttpRequest): Promise<FormData> {
	const type = request.headers.get("content-type") ?? "";
	if (!/^(multipart\/form-data|application\/x-www-form-urlencoded)/i.test(type)) {
		throw new Refusal(415, "UNSUPPORTED_MEDIA_TYPE", "Send multipart/form-data.");
	}
	const chunks: Uint8Array[] = [];
	for await (const chunk of request.body(BODY_MAX)) chunks.push(chunk);
	try {
		return await new Response(Buffer.concat(chunks), { headers: { "content-type": type } }).formData();
	} catch {
		throw new Refusal(400, "VALIDATION_ERROR", "The form can't be read.");
	}
}

const field = (form: FormData, ...names: string[]): string => {
	for (const name of names) {
		const value = form.get(name);
		if (typeof value === "string" && value.trim() !== "") return value.trim();
	}
	return "";
};

function contextOf(form: FormData): Context {
	const values = {
		url: field(form, "url"),
		version: [field(form, "app_version"), field(form, "release")].filter((part) => part !== "").join(" · "),
		os: [field(form, "os_name"), field(form, "os_version")].filter((part) => part !== "").join(" "),
		element: field(form, "element"),
		diagnostics: field(form, "diagnostics"),
	};
	const kept = Object.entries(values).filter(
		([name, value]) => value !== "" && value.length <= CONTEXT_MAX[name as keyof typeof CONTEXT_MAX],
	);
	return Object.fromEntries(kept) as Context;
}

async function imagesOf(form: FormData): Promise<readonly { readonly type: string; readonly bytes: Uint8Array }[]> {
	const files = [...form.getAll("image"), ...form.getAll("images")].filter((file) => typeof file !== "string");
	if (files.length > IMAGES_MAX) throw new Refusal(400, "VALIDATION_ERROR", `At most ${IMAGES_MAX} images.`);
	const images = [];
	for (const file of files) {
		if (file.size === 0) continue;
		if (file.size > IMAGE_MAX) throw new Refusal(413, "PAYLOAD_TOO_LARGE", "An image is larger than 10 MB.");
		const bytes = new Uint8Array(await file.arrayBuffer());
		const type = imageType(bytes);
		if (type === undefined) throw new Refusal(415, "UNSUPPORTED_MEDIA_TYPE", "Images are PNG, JPEG or WebP.");
		images.push({ type, bytes });
	}
	return images;
}

function kindOf(form: FormData): CaptureKind {
	const kind = field(form, "kind") || "issue";
	if (kind === "issue" || kind === "feature_request" || kind === "other") return kind;
	throw new Refusal(400, "VALIDATION_ERROR", "kind is issue, feature_request or other.");
}

const usually = (settings: Settings): Record<CaptureKind, Action> => ({
	issue: settings.onIssue,
	feature_request: settings.onRequest,
	other: settings.onOther,
});

/** What happens: the app's setting for its kind, unless the sender asked for another this version knows. */
function actionOf(form: FormData, kind: CaptureKind, settings: Settings): Action {
	const intent = field(form, "intent");
	const usual = usually(settings)[kind];
	if (intent === "") return usual;
	if (intent === "save" || intent === "plan" || intent === "fix") return intent;
	if (intent !== "ship") throw new Refusal(400, "VALIDATION_ERROR", "intent is save, plan, fix or ship.");
	// As far as a device may go: the change waits for you, ready.
	return settings.devices === "ship" || usual === "ship" ? "ship" : "fix";
}

/** The capture's id: the sender's own (so a retry is one capture), else a new one. */
function idOf(form: FormData, device: DeviceRow): string {
	const given = field(form, "capture_id");
	if (given === "") return uuidv7();
	if (!/^[A-Za-z0-9_-]{8,64}$/.test(given)) {
		throw new Refusal(400, "VALIDATION_ERROR", "capture_id is 8 to 64 letters, digits, - or _.");
	}
	// A device's own namespace: no device finds or takes another's by its id.
	return hashToken(`${device.id}:${given}`).slice(0, 32);
}

/**
 * What a device reads back: where its capture stands, and, where the app lets devices talk, what the agent said. What a
 * command printed stays on the Pi always.
 */
const said = (row: CaptureRow, settings: Settings) => ({
	id: row.id,
	state: row.state,
	branch: row.branch === "" ? null : row.branch,
	...(settings.devices === "send"
		? {}
		: { message: row.said, size: row.size, link: row.link === "" ? null : row.link }),
});

/** Where captures' images wait on this Pi. */
export const imagesDir = (dataDir: string, capture: string) => join(dataDir, "quickfix", "images", capture);

/** Where a browser that isn't signed in to Pi Roam keeps the approval it came for, in its own storage. */
const KEPT = JSON.stringify("quickfix approval");
const HERE = `location.search.startsWith(${JSON.stringify(`?modal=${ConnectRoute}/`)})`;
const LEFT = `try { if (${HERE}) localStorage.setItem(${KEPT}, JSON.stringify([Date.now(), location.search])); } catch {}`;
/** Goes nowhere but to this site's own start page, where Approve still has to be pressed. */
const BACK = `try { (() => {
	const kept = localStorage.getItem(${KEPT});
	if (kept === null || localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)}) === null) return;
	localStorage.removeItem(${KEPT});
	const [at, search] = JSON.parse(kept);
	if (Date.now() - at < ${LINK_MS} && !(${HERE})) location.replace("/" + search);
})(); } catch {}`;

/** Contributes the routes. */
export function serveIntake(host: FacetHost<PiRoamPrincipal>, place: Place): void {
	contribute(host, quickfixPlugin.id("intake"), (self) => {
		const store = self.get(Store, {});
		const runtime = self.registry(ServerRuntime);
		const addresses = self.registry(PublicAddresses);
		const limits = new Map<string, () => void>();
		const limited = (what: string, most: number) => {
			if (!limits.has(what)) limits.set(what, limiter(most));
			limits.get(what)!();
		};
		const appRow = async (id: AppId, ctx: Ctx) => {
			const app = (await store.apps.one.page({ app: id }, 1, ctx)).items[0];
			if (app === undefined) throw new Refusal(404, "NOT_FOUND", "This app is gone.");
			return app;
		};

		const deviceOf = async (request: HttpRequest, ctx: Ctx): Promise<DeviceRow> => {
			const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
			const device = token === undefined ? null : await store.deviceOf({ hash: hashToken(token) }, ctx);
			if (device === null) throw new Refusal(401, "UNAUTHORIZED", "This device isn't paired.");
			return device;
		};

		/**
		 * The app a request is for: the one it names, else the one its device was connected on. A device of one app alone
		 * reaches no other.
		 */
		const meant = (device: DeviceRow, named: string, ctx: Ctx) => {
			if (named !== "" && !APP.test(named)) {
				throw new Refusal(400, "VALIDATION_ERROR", "app is an app's id, as its page in Pi Roam shows it.");
			}
			if (keptOut(device, named)) {
				throw new Refusal(403, WRONG_APP, "This device is paired with one app only. Connect it again.");
			}
			return appRow(named === "" ? device.app : (named as AppId), ctx);
		};

		/**
		 * Where an owner approves a browser: in Pi Roam at the address this was asked at, or, through a tunnel, which passes
		 * only this plugin on, at Pi Roam's own. Without a public address that is the one on its own computer. It holds
		 * nothing of the Pi's and keeps nothing of who asks.
		 */
		const approval = async (request: HttpRequest, ctx: Ctx): Promise<HttpResponse> => {
			const { items } = await store.apps.all.page({}, 200, ctx);
			const tunneled = items.some(({ settings }) => settings.host === new URL(request.origin).host);
			const [own] = addresses.value;
			const base = !tunneled
				? request.origin
				: own !== undefined
					? own.kind === "relay"
						? own.base
						: own.origin
					: `http://127.0.0.1:${runtime.value.listening()?.port ?? 8799}`;
			// `apps`: this Pi's approval reads the app a tag names.
			return answer(200, { page: `${base}/?modal=${ConnectRoute}`, apps: true });
		};

		/** Trades a one-time secret for a token: a link's, or a grant with the secret its browser kept. */
		const connect = async (request: HttpRequest, ctx: Ctx): Promise<HttpResponse> => {
			// No limit on tries: one would let a stranger keep you from pairing, and 128 bits aren't guessed in ten minutes.
			const body = (await request.json(4_096)) as { link?: unknown; grant?: unknown; verifier?: unknown } | null;
			const { link, grant, verifier } = body ?? {};
			const secret =
				typeof grant === "string" ? grant : typeof link === "string" ? link.split(LINK_HASH).pop()! : "";
			if (secret === "") throw new Refusal(400, "VALIDATION_ERROR", "link is missing.");
			const token = `qf_${newToken()}`;
			const made = await store.redeem(
				{
					hash: hashToken(secret.trim()),
					origin: request.headers.get("origin") ?? "",
					challenge: typeof verifier === "string" ? createHash("sha256").update(verifier).digest("hex") : "",
					called: browserName(request.headers.get("user-agent") ?? ""),
					device: uuidv7(),
					token: hashToken(token),
				},
				ctx,
			);
			if ("refused" in made) throw new Refusal(403, "FORBIDDEN", REFUSED[made.refused]);
			return answer(201, { token, device: made.name });
		};

		const send = async (request: HttpRequest, ctx: Ctx): Promise<HttpResponse> => {
			// Who it is comes before its body: a stranger's images are never read.
			const device = await deviceOf(request, ctx);
			limited(device.id, SENDS_A_MINUTE);
			const form = await formOf(request);
			const app = await meant(device, field(form, "app"), ctx);
			const text = field(form, "text");
			if (text === "" || text.length > TEXT_MAX) {
				throw new Refusal(400, "VALIDATION_ERROR", `text is 1 to ${TEXT_MAX} characters.`);
			}
			const kind = kindOf(form);
			const action = actionOf(form, kind, app.settings);
			const id = idOf(form, device);
			const known = await store.capture({ id }, ctx);
			if (known !== null) return answer(200, said(known, app.settings));
			const since = (epochNow() - DAY_MS) as CaptureRow["at"];
			if ((await store.sentSince({ app: app.app, since }, ctx)) >= A_DAY)
				throw new Refusal(429, "RATE_LIMITED", `At most ${A_DAY} captures a day.`);
			const images = await imagesOf(form);
			const dir = imagesDir(runtime.value.dataDir, id);
			const names = images.map(({ type }, index) => `${index + 1}.${type}`);
			if (images.length > 0) {
				await mkdir(dir, { recursive: true, mode: 0o700 });
				await Promise.all(
					images.map(({ bytes }, index) => writeFile(join(dir, names[index]!), bytes, { mode: 0o600 })),
				);
			}
			const { added, row } = await store.add(
				{
					id,
					app: app.app,
					at: epochNow(),
					kind,
					text,
					context: contextOf(form),
					device: device.name,
					deviceId: device.id,
					action,
					approved: 0,
					said: "",
					ask: "",
					turn: 0,
					ship: "",
					head: "",
					size: "",
					link: "",
					images: names,
					state: action === "save" ? "saved" : "queued",
					step: action === "save" ? "none" : "start",
					note: "",
					branch: "",
					worktree: "",
					session: null,
					run: 1,
					startedAt: 0 as CaptureRow["startedAt"],
					saidAt: 0 as CaptureRow["saidAt"],
					outcome: "",
					reminded: 0,
					failures: 0,
				},
				ctx,
			);
			return answer(added ? 201 : 200, said(row, app.settings));
		};

		const status = async (request: HttpRequest, ctx: Ctx): Promise<HttpResponse> => {
			const device = await deviceOf(request, ctx);
			const row = await store.capture({ id: request.params.id ?? "" }, ctx);
			// Its own, in whichever app; and, as ever, any of the app it was connected on.
			if (row === null || (row.deviceId !== device.id && row.app !== device.app)) {
				throw new Refusal(404, "NOT_FOUND", "No such capture.");
			}
			return answer(200, said(row, (await appRow(row.app, ctx)).settings));
		};

		/** What the sheet draws: what this device may do, and its own newest captures. */
		const recent = async (request: HttpRequest, ctx: Ctx): Promise<HttpResponse> => {
			const device = await deviceOf(request, ctx);
			limited(`${device.id} reads`, READS_A_MINUTE);
			const { app, settings } = await meant(device, request.query.get("app") ?? "", ctx);
			const asked = request.query.get("release") ?? "";
			const release = /^[0-9a-f]{7,40}$/i.test(asked) ? asked : undefined;
			// Of the app that asks alone: a device sends to several.
			const { items } = await store.captures.ofDevice.page({ device: device.id }, 200, ctx);
			const here = items.filter((row) => row.app === app).slice(0, RECENT);
			const captures = await Promise.all(
				here.map(async (row) => ({
					...said(row, settings),
					text: row.text,
					kind: row.kind,
					at: row.at,
					// Whether the app that asks runs the change already.
					live: release !== undefined && row.state === "shipped" && (await place.live(row, release, ctx)),
				})),
			);
			return answer(200, { devices: settings.devices, usually: usually(settings), captures });
		};

		/** A person's answer, go-ahead, ship or "it works", from the device that sent the capture. */
		const reply = async (request: HttpRequest, ctx: Ctx): Promise<HttpResponse> => {
			const device = await deviceOf(request, ctx);
			limited(device.id, SENDS_A_MINUTE);
			const body = (await request.json(32_768)) as { do?: unknown; text?: unknown } | null;
			const row = await store.capture({ id: request.params.id ?? "" }, ctx);
			if (row === null || row.deviceId !== device.id) throw new Refusal(404, "NOT_FOUND", "No such capture.");
			// What a device may do is said by the app the capture is in.
			const { settings } = await appRow(row.app, ctx);
			const text = typeof body?.text === "string" ? body.text.trim() : "";
			const what = body?.do;
			if (what !== "reply" && what !== "approve" && what !== "ship" && what !== "confirm") {
				throw new Refusal(400, "VALIDATION_ERROR", "do is reply, approve, ship or confirm.");
			}
			if (what === "reply" && (text === "" || text.length > TEXT_MAX)) {
				throw new Refusal(400, "VALIDATION_ERROR", `text is 1 to ${TEXT_MAX} characters.`);
			}
			if (settings.devices === "send" || (what === "ship" && settings.devices !== "ship")) {
				throw new Refusal(403, "FORBIDDEN", "This app's settings leave that to Pi Roam.");
			}
			const set = {
				reply: () => replied(row, text),
				approve: () => approved(row),
				ship: () => shipped(row, "device"),
				confirm: () => confirmed(row),
			}[what]();
			if (set === undefined || !(await store.move({ id: row.id, run: row.run, state: row.state, set }, ctx))) {
				throw new Refusal(409, "CONFLICT", "The capture has moved on.");
			}
			return answer(200, said({ ...row, ...set } as CaptureRow, settings));
		};

		// Text under its own type, not `bytes`: Pi gives those to no other site, and a web app loads this one. It is the
		// same for everybody and holds nothing of the Pi's.
		const widget = async (): Promise<HttpResponse> => ({
			kind: "html",
			body: WIDGET,
			headers: { "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": "public, max-age=3600" },
		});

		/** A route any origin reaches, anonymous to Pi: its token is the only thing that lets it in. */
		const open = (handle: (request: HttpRequest, ctx: Ctx) => Promise<HttpResponse>) => ({
			crossSite: true as const,
			handler: async (request: HttpRequest, ctx: Ctx): Promise<HttpResponse> => {
				try {
					return await handle(request, ctx);
				} catch (error) {
					const refusal = refusalOf(error);
					if (refusal.status === 500) reportError("quickfix: a request failed", error, ctx);
					return {
						kind: "json",
						status: refusal.status,
						headers: CORS,
						value: { success: false, error: { code: refusal.code, message: refusal.message } },
					};
				}
			},
		});
		const preflight = open(async () => ({ kind: "json", status: 204, headers: CORS, value: null }));
		const at = (path: string) => quickfixPlugin.route(path);
		const routes = {
			[`GET ${at("api/v1/connect")}`]: open(approval),
			[`POST ${at("api/v1/connect")}`]: open(connect),
			[`OPTIONS ${at("api/v1/connect")}`]: preflight,
			[`POST ${at("api/v1/feedback")}`]: open(send),
			[`GET ${at("api/v1/feedback")}`]: open(recent),
			[`OPTIONS ${at("api/v1/feedback")}`]: preflight,
			[`GET ${at("api/v1/feedback/:id")}`]: open(status),
			[`OPTIONS ${at("api/v1/feedback/:id")}`]: preflight,
			[`POST ${at("api/v1/feedback/:id/reply")}`]: open(reply),
			[`OPTIONS ${at("api/v1/feedback/:id/reply")}`]: preflight,
			[`GET ${at("quickfix.js")}`]: open(widget),
		};
		self.contribute(Http, { routes });
	});
	// Signing in ends on Pi Roam's start page: an approval that waited for it is opened again.
	contribute(host, quickfixPlugin.id("signed-out"), (self) =>
		self.contribute(PageHeadScripts, { source: LEFT, when: "signedOut" }),
	);
	contribute(host, quickfixPlugin.id("signed-in"), (self) =>
		self.contribute(PageHeadScripts, { source: BACK, when: "always" }),
	);
	// The tunnels' host names, from the next request on. Not the Pi's public address: invite links stay as they are.
	contribute(host, quickfixPlugin.id("tunnel"), (self) => {
		const apps = self.liveQuery(self.get(Store, {}).apps.all, {}, { first: 200 });
		self.contribute(
			Http,
			self.derive([apps], ([{ rows }]) => ({
				hosts: [...new Set(rows.map((row) => row.settings.host).filter((name) => name !== ""))],
			})),
		);
	});
}

/** `error` as the sender reads it: a body cut short or too large keeps its status, anything else says nothing. */
function refusalOf(error: unknown): Refusal {
	if (error instanceof Refusal) return error;
	const status =
		error instanceof Error && error.name === "HttpFailure" ? (error as Error & { status: number }).status : 500;
	if (status === 413) return new Refusal(413, "PAYLOAD_TOO_LARGE", "The request is too large.");
	if (status === 400) return new Refusal(400, "VALIDATION_ERROR", "The request can't be read.");
	return new Refusal(500, "INTERNAL_ERROR", "Something went wrong on the Pi.");
}

/** Removes a capture's images. */
export const dropImages = (dataDir: string, capture: string) =>
	rm(imagesDir(dataDir, capture), { recursive: true, force: true });
