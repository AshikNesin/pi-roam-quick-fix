// A real Pi Roam server with this plugin, a git repository to fix, a Coding project added to Quick fix, and a scripted
// model in the agent's place.
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type IdOf,
	idOf,
	type PiRoamPrincipal,
	type Reference,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { Connect } from "../connect.ts";
import {
	AppKind,
	type Capture,
	FIRST_SETTINGS,
	type Project as ProjectOf,
	REPORT_TOOL,
	type Settings,
} from "../contract.ts";
import { quickfixPlugin } from "../plugin.ts";
import { type AppId, Store } from "../store.ts";

export const ROOT = fileURLToPath(new URL("../", import.meta.url));
export const FEEDBACK = quickfixPlugin.route("api/v1/feedback");
export const CONNECT = quickfixPlugin.route("api/v1/connect");
export const PNG = Buffer.from(
	"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
	"base64",
);

/** The agent runs a shell command in its worktree. */
export const shell = (command: string) =>
	callAnswer("codemode", { code: `return await tools.bash({ command: ${JSON.stringify(command)} });` });
/** The agent reports. */
export const reports = (outcome: string, summary: string) =>
	callAnswer("codemode", { code: `return await tools.${REPORT_TOOL}(${JSON.stringify({ outcome, summary })});` });

export type Answer = { status: number; body: Record<string, unknown>; headers: Record<string, unknown> };
export type World = Awaited<ReturnType<typeof world>>;

export const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

export async function world(
	script: readonly string[],
	settings: Partial<Settings> = {},
	options: { model?: false; remote?: true } = {},
) {
	const folder = await mkdtemp(join(tmpdir(), "quickfix-"));
	git(folder, "init", "-q", "-b", "main");
	git(folder, "config", "user.email", "test@example.com");
	git(folder, "config", "user.name", "Test");
	await writeFile(join(folder, "price.txt"), "1242\n");
	git(folder, "add", "-A");
	git(folder, "commit", "-q", "-m", "start");
	// Where it ships to, for the cases that do.
	const remote = `${folder}-remote.git`;
	if (options.remote === true) {
		git(folder, "clone", "-q", "--bare", folder, remote);
		git(folder, "remote", "add", "origin", remote);
	}
	let t: TestServer = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	const owner = await machineOwner(t, context);
	const asServer = <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => t.host.root(fn, context);
	const as = async <T>(who: PagePerson, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
		(await t.client(who, context)).root(fn, context);
	const by = { kind: "person", person: owner.person } as const;
	const pi = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const provider = await testModelProvider(t, { workspace: pi, by: owner, script }, context);
	const defaults = await asServer(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: SessionDefaultsKind.name });
		return until(one.thing, (id) => id !== "", within("the defaults", ctx));
	});
	await as(owner, async (ctx) => {
		const held = await ctx.get(SessionDefaultsKind.contract, {
			workspace: pi,
			thing: idOf(SessionDefaultsKind, {
				thing: defaults,
				kind: SessionDefaultsKind.name,
				implements: [],
			} as never)!,
		});
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		if (options.model !== false) await withTicks(held, "edit")!.setFields({ model }, ctx);
	});
	// After the default model: a project copies the defaults it is made under.
	const { project, quickfix } = await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const made = await makeWorkspace(
			things,
			Project,
			{ workspace: pi, name: "Shop", input: { folder: ids.folder(folder) }, by },
			ctx,
		);
		// The Pi's one Quick fix, there since the plugin registered.
		const one = await ctx.get(OneThing, { kind: AppKind.name });
		const thing = await until(one.thing, (id) => id !== "", within("Quick fix", ctx));
		return { project: made.workspace, quickfix: thing as IdOf<typeof AppKind> };
	});
	/** Quick fix itself, as `who` holds it. */
	const whole = async <T>(who: PagePerson, fn: (held: Whole, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
		as(who, async (ctx) => fn(edits(await ctx.get(AppKind.contract, { workspace: pi, thing: quickfix }))!, ctx));

	/** One more project of Quick fix, for the same Coding project: another app of one repository. */
	const another = async (name: string, workspace: WorkspaceId = project) =>
		(await whole(owner, (held, ctx) => held.add({ workspace, name }, ctx))).project as AppId;
	const app = await another("Shop web");

	/** Stops the server and starts it again on the same data. */
	const restart = async () => {
		t = await t.restart(context);
	};

	/** Runs `fn` with Quick fix as `who` holds it, looked at from project `of`: its settings, its captures, its links. */
	const holding = <T>(
		fn: (held: Held, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
		who: PagePerson = owner,
		of: AppId = app,
	) =>
		whole(who, (held, ctx) => {
			const found = () => held.projects.value.find(({ id }) => id === of)!;
			return fn(
				{
					...held,
					project: {
						get value() {
							return found();
						},
					},
					settings: {
						get value() {
							return found().settings;
						},
					},
					captures: {
						get value() {
							return held.captures.value.filter(({ project }) => project === of);
						},
					},
					configure: (next, at) => held.configure({ project: of, name: found().name, settings: next }, at),
					pair: (link, at) => held.pair({ project: of, ...link }, at),
				},
				ctx,
			);
		});
	await holding((held, ctx) => held.configure({ ...FIRST_SETTINGS, folder, ...settings }, ctx));

	/** A request as a sender makes it; `host` as the tunnel passes it on. */
	const call = (
		method: string,
		path: string,
		{ body, headers = {}, host }: { body?: FormData | object; headers?: Record<string, string>; host?: string } = {},
	): Promise<Answer> =>
		new Promise((resolve, reject) => {
			void (async () => {
				const form = body instanceof FormData;
				const encoded = body === undefined ? undefined : new Response(form ? body : JSON.stringify(body));
				const type = form ? encoded!.headers.get("content-type")! : "application/json";
				const sent = request(
					{
						host: "127.0.0.1",
						port: t.port,
						method,
						path,
						headers: {
							...(encoded === undefined ? {} : { "content-type": type }),
							...(host === undefined ? {} : { host }),
							...headers,
						},
					},
					(got) => {
						const chunks: Buffer[] = [];
						got.on("data", (chunk) => chunks.push(chunk));
						got.on("end", () => {
							const text = Buffer.concat(chunks).toString();
							let read: Record<string, unknown> = {};
							try {
								read = JSON.parse(text);
							} catch {
								read = { text };
							}
							resolve({ status: got.statusCode!, body: read, headers: got.headers });
						});
					},
				);
				sent.on("error", reject);
				sent.end(encoded === undefined ? undefined : Buffer.from(await encoded.arrayBuffer()));
			})().catch(reject);
		});

	const pair = async (name = "Phone"): Promise<string> => {
		const { link } = await holding((held, ctx) => held.pair({ name, site: "" }, ctx));
		const { status, body } = await call("POST", CONNECT, { body: { link } });
		if (status !== 201) throw new Error(`pairing answered ${status}: ${JSON.stringify(body)}`);
		return (body.data as { token: string }).token;
	};
	const send = (token: string, fields: Record<string, string | Blob>, host?: string) => {
		const form = new FormData();
		for (const [name, value] of Object.entries(fields)) form.append(name, value);
		return call("POST", FEEDBACK, {
			body: form,
			headers: { authorization: `Bearer ${token}` },
			...(host === undefined ? {} : { host }),
		});
	};
	/** The newest capture once it is `state`; fails with where it stood. */
	const reaches = async (state: Capture["state"], ms = 25_000): Promise<Capture> => {
		const end = Date.now() + ms;
		for (;;) {
			const [row] = await holding(async (held) => held.captures.value);
			if (row?.state === state) return row;
			if (Date.now() > end) throw new Error(`the capture is ${row?.state}, not ${state}: ${row?.note}`);
			await new Promise((resolve) => setTimeout(resolve, 200));
		}
	};
	const close = async () => {
		await t.close(context);
		await rm(folder, { recursive: true, force: true });
		await rm(remote, { recursive: true, force: true });
	};
	/** What a paired device says about a capture it sent. */
	const says = (token: string, id: string, body: object) =>
		call("POST", `${FEEDBACK}/${id}/reply`, { body, headers: { authorization: `Bearer ${token}` } });
	/** What a paired device reads of its captures. */
	const recent = async (token: string, release = "") =>
		(await call("GET", `${FEEDBACK}?release=${release}`, { headers: { authorization: `Bearer ${token}` } })).body
			.data as { devices: string; captures: Record<string, unknown>[] };
	/** The captures as they are kept, with what came along. */
	const captures = (of: AppId = app) =>
		asServer(async (ctx) => (await ctx.get(Store, {})).captures.ofApp.page({ app: of }, 20, ctx));
	/** An owner's approval of a browser, as its page asks for it. */
	const approve = (origin: string, challenge: string, who: PagePerson = owner, of: AppId = app) =>
		as(who, async (ctx) => {
			const held = await ctx.get(Connect, {});
			return held.approve({ app: of, name: "Chrome on Mac", origin, challenge }, ctx);
		});
	return {
		another,
		approve,
		captures,
		get t() {
			return t;
		},
		folder,
		remote,
		says,
		recent,
		owner,
		pi,
		project,
		app,
		/** Quick fix's page in Pi Roam. */
		page: `/at/w/${pi}/t/${quickfix}`,
		whole,
		asServer,
		as,
		holding,
		call,
		pair,
		send,
		reaches,
		restart,
		close,
	};
}

const edits = (held: Reference<typeof AppKind.contract>) => withTicks(held, "edit", "read");
/** Quick fix as an owner holds it. */
type Whole = NonNullable<ReturnType<typeof edits>>;
/** The same, with one project's settings, captures and links in the place of all of them. */
type Held = Omit<Whole, "captures" | "configure" | "pair"> & {
	project: { readonly value: ProjectOf };
	settings: { readonly value: Settings };
	captures: { readonly value: readonly Capture[] };
	configure: (settings: Settings, ctx: Ctx<PiRoamPrincipal>) => Promise<null>;
	pair: (link: { name: string; site: string }, ctx: Ctx<PiRoamPrincipal>) => Promise<{ link: string; until: number }>;
};
