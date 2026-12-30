// What senders reach: pairing, sending a capture, asking how it stands. The token names the device and its app; nothing
// in a message widens what happens to it. The fields and answers are FeedbackBee's, so its SDKs send here.
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
	type Ctx,
	contribute,
	epochNow,
	type FacetHost,
	type PiRoamPrincipal,
	reportError,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import {
	Http,
	type HttpRequest,
	type HttpResponse,
	hashToken,
	newToken,
	ServerRuntime,
} from "@earendil-works/pi-roam/v1/server";
import type { Action, CaptureKind, Context, Settings } from "./contract.ts";
import { quickfixPlugin } from "./plugin.ts";
import { type CaptureRow, type DeviceRow, Store } from "./store.ts";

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
const A_DAY = 200;
const DAY_MS = 24 * 60 * 60_000;

/** A code's letters: none that reads as another. */
const LETTERS = "ABCDEFGHJKMNPQRSTVWXYZ23456789";

/** A new pairing code: `ABCDE-FGHJK`, some 49 bits. */
export function newCode(): string {
	const bytes = Buffer.from(newToken(64), "base64url").filter((byte) => byte < LETTERS.length * 8);
	const letters = [...bytes.subarray(0, 10)].map((byte) => LETTERS[byte % LETTERS.length]).join("");
	return letters.length === 10 ? `${letters.slice(0, 5)}-${letters.slice(5)}` : newCode();
}

/** A code as it is kept: however it was typed. */
export const codeHash = (code: string) => hashToken(code.toUpperCase().replace(/[^A-Z0-9]/g, ""));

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

const answer = (status: number, data: Record<string, string | number | null>): HttpResponse => ({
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

/** What happens: the app's setting for its kind, unless the sender asked for another this version knows. */
function actionOf(form: FormData, kind: CaptureKind, settings: Settings): Action {
	const intent = field(form, "intent");
	if (intent === "save" || intent === "fix") return intent;
	if (intent !== "") throw new Refusal(400, "VALIDATION_ERROR", "intent is save or fix.");
	return kind === "issue" ? settings.onIssue : kind === "feature_request" ? settings.onRequest : settings.onOther;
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

/** What a device reads back: where its capture stands. The agent's words and a check's output stay on the Pi. */
const said = ({ id, state, branch }: CaptureRow) => ({ id, state, branch: branch === "" ? null : branch });

/** Where captures' images wait on this Pi. */
export const imagesDir = (dataDir: string, capture: string) => join(dataDir, "quickfix", "images", capture);

/** Contributes the routes. */
export function serveIntake(host: FacetHost<PiRoamPrincipal>): void {
	contribute(host, quickfixPlugin.id("intake"), (self) => {
		const store = self.get(Store, {});
		const runtime = self.registry(ServerRuntime);
		const limits = new Map<string, () => void>();

		const deviceOf = async (request: HttpRequest, ctx: Ctx): Promise<DeviceRow> => {
			const token = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
			const device = token === undefined ? null : await store.deviceOf({ hash: hashToken(token) }, ctx);
			if (device === null) throw new Refusal(401, "UNAUTHORIZED", "This device isn't paired.");
			return device;
		};

		const pair = async (request: HttpRequest, ctx: Ctx): Promise<HttpResponse> => {
			// No limit on tries: one would let a stranger keep you from pairing, and ten letters aren't guessed in ten minutes.
			const body = await request.json(4_096);
			const code = body !== null && typeof body === "object" && "code" in body ? body.code : undefined;
			if (typeof code !== "string") throw new Refusal(400, "VALIDATION_ERROR", "code is missing.");
			const token = `qf_${newToken()}`;
			const device = await store.redeem({ code: codeHash(code), device: uuidv7(), token: hashToken(token) }, ctx);
			if (device === null) throw new Refusal(403, "FORBIDDEN", "That code is wrong, used or too old.");
			return answer(201, { token, device: device.name });
		};

		const send = async (request: HttpRequest, ctx: Ctx): Promise<HttpResponse> => {
			// Who it is comes before its body: a stranger's images are never read.
			const device = await deviceOf(request, ctx);
			if (!limits.has(device.id)) limits.set(device.id, limiter(SENDS_A_MINUTE));
			limits.get(device.id)!();
			const app = (await store.apps.one.page({ app: device.app }, 1, ctx)).items[0];
			if (app === undefined) throw new Refusal(404, "NOT_FOUND", "This app is gone.");
			const form = await formOf(request);
			const text = field(form, "text");
			if (text === "" || text.length > TEXT_MAX) {
				throw new Refusal(400, "VALIDATION_ERROR", `text is 1 to ${TEXT_MAX} characters.`);
			}
			const kind = kindOf(form);
			const action = actionOf(form, kind, app.settings);
			const id = idOf(form, device);
			const known = await store.capture({ id }, ctx);
			if (known !== null) return answer(200, said(known));
			const since = (epochNow() - DAY_MS) as CaptureRow["at"];
			if ((await store.sentSince({ app: device.app, since }, ctx)) >= A_DAY)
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
					app: device.app,
					at: epochNow(),
					kind,
					text,
					context: contextOf(form),
					device: device.name,
					images: names,
					state: action === "fix" ? "queued" : "saved",
					step: action === "fix" ? "start" : "none",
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
			return answer(added ? 201 : 200, said(row));
		};

		const status = async (request: HttpRequest, ctx: Ctx): Promise<HttpResponse> => {
			const device = await deviceOf(request, ctx);
			const row = await store.capture({ id: request.params.id ?? "" }, ctx);
			if (row === null || row.app !== device.app) throw new Refusal(404, "NOT_FOUND", "No such capture.");
			return answer(200, said(row));
		};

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
			[`POST ${at("api/v1/pair")}`]: open(pair),
			[`OPTIONS ${at("api/v1/pair")}`]: preflight,
			[`POST ${at("api/v1/feedback")}`]: open(send),
			[`OPTIONS ${at("api/v1/feedback")}`]: preflight,
			[`GET ${at("api/v1/feedback/:id")}`]: open(status),
			[`OPTIONS ${at("api/v1/feedback/:id")}`]: preflight,
		};
		self.contribute(Http, { routes });
	});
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
