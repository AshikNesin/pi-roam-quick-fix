// A capture's worktree and the commands the plugin itself runs there: git, the setup and the check. The plugin runs
// them, never the agent's word for them.
import type { Context } from "@earendil-works/pi-roam/v1";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";
import type { ShipBy } from "./contract.ts";

/** What of a command's output is kept: its end, where the errors are. */
const TAIL = 6_000;
const GIT_MS = 60_000;
/** A look at the remote before a fix starts: without an answer it starts from what is here. */
const LOOK_MS = 20_000;
/** An install or a test suite. */
const COMMAND_MS = 20 * 60_000;

/** `output`: both streams, as a person reads them; `stdout`: what git answers, no warning in it. */
export type Ran = { readonly ok: boolean; readonly output: string; readonly stdout: string };

/** Runs `command` in `cwd` on `host`; a command that couldn't run at all reads as failed, with why. */
export async function run(
	host: MachineHost,
	command: string | readonly string[],
	cwd: string,
	timeout: number,
	ctx: Context,
): Promise<Ran> {
	let output = "";
	let stdout = "";
	const result = await host.env.exec(
		command,
		{
			cwd,
			// Milliseconds, as pi-env takes them.
			timeout,
			onOutput: (text, _context, { stream }) => {
				output = (output + text).slice(-TAIL);
				if (stream === "stdout") stdout = (stdout + text).slice(-TAIL);
			},
		},
		ctx,
	);
	if (!result.ok) return { ok: false, output: `${output}\n${result.error.message}`.trim(), stdout: stdout.trim() };
	return { ok: result.value.exitCode === 0, output: output.trim(), stdout: stdout.trim() };
}

const git = (host: MachineHost, cwd: string, args: readonly string[], ctx: Context) =>
	run(host, ["git", ...args], cwd, GIT_MS, ctx);

/** Runs git and answers its output; throws its words when it fails. */
async function mustGit(host: MachineHost, cwd: string, args: readonly string[], ctx: Context): Promise<string> {
	const { ok, output, stdout } = await git(host, cwd, args, ctx);
	if (!ok) throw new Error(`git ${args[0]}: ${output}`);
	return stdout;
}

/** The branch fixes start from: the one set, else the one the repository has checked out. */
async function baseOf(host: MachineHost, folder: string, base: string, ctx: Context): Promise<string> {
	return base !== "" ? base : mustGit(host, folder, ["rev-parse", "--abbrev-ref", "HEAD"], ctx);
}

/** The config key that holds the commit `branch` started from. */
const startOf = (branch: string) => `branch.${branch}.quickfixstart`;
/** The config key that holds the branch it started from, where it ships to. */
const baseKey = (branch: string) => `branch.${branch}.quickfixbase`;

const REMOTE = "origin";

/** A ref of the plugin's own: the person's own view of the remote stays as it is. */
const fetchedRef = (base: string) => `refs/quickfix/base/${base}`;

/** Fetches `base` from the remote; `undefined` when there is none or it doesn't answer, else the commit it is at. */
async function fetched(
	host: MachineHost,
	path: string,
	base: string,
	timeout: number,
	ctx: Context,
): Promise<string | undefined> {
	const target = fetchedRef(base);
	const got = await run(
		host,
		["git", "fetch", "--no-tags", "-q", REMOTE, `+refs/heads/${base}:${target}`],
		path,
		timeout,
		ctx,
	);
	return got.ok ? mustGit(host, path, ["rev-parse", target], ctx) : undefined;
}

const isAncestor = async (host: MachineHost, path: string, older: string, newer: string, ctx: Context) =>
	(await git(host, path, ["merge-base", "--is-ancestor", older, newer], ctx)).ok;

/** `text` as a branch's readable part. */
export function slug(text: string): string {
	const words = text
		.toLowerCase()
		.normalize("NFKD")
		.replace(/[^a-z0-9]+/g, " ")
		.trim()
		.split(" ")
		.slice(0, 6)
		.join("-")
		.slice(0, 40)
		.replace(/-+$/, "");
	return words === "" ? "capture" : words;
}

/**
 * Makes `branch` in a worktree of its own at `path`; one already there (a retried start) is taken as it is. One at a
 * time: git refuses a second writer of a repository's config.
 */
export async function addWorktree(
	host: MachineHost,
	{ folder, base, branch, path }: { folder: string; base: string; branch: string; path: string },
	ctx: Context,
): Promise<void> {
	const there = await git(host, path, ["rev-parse", "--abbrev-ref", "HEAD"], ctx);
	if (!there.ok || there.stdout !== branch) {
		const from = await baseOf(host, folder, base, ctx);
		// The remote's newer state when the branch here is only behind it; one with commits of its own is taken as it is.
		const name = from.replace(new RegExp(`^${REMOTE}/`), "");
		const remote = await fetched(host, folder, name, LOOK_MS, ctx);
		const newer = remote !== undefined && (await isAncestor(host, folder, from, remote, ctx));
		await mustGit(host, folder, ["config", baseKey(branch), name], ctx);
		await mustGit(host, folder, ["worktree", "add", "--no-track", "-b", branch, path, newer ? remote : from], ctx);
	} else if ((await git(host, path, ["config", startOf(branch)], ctx)).ok) return;
	// Where it started, kept in the repository's own config: the base may move on meanwhile.
	const start = await mustGit(host, path, ["rev-parse", "HEAD"], ctx);
	await mustGit(host, folder, ["config", startOf(branch), start], ctx);
}

/** Puts back the tracked files a setup command changed (a lockfile, say): they are no part of the fix. */
export const restore = (host: MachineHost, path: string, ctx: Context) =>
	mustGit(host, path, ["reset", "--hard", "-q"], ctx);

/** Where `branch` leaves its base: where it started, or, once it was put on top of a newer base, there. */
async function forkOf(host: MachineHost, path: string, branch: string, ctx: Context): Promise<string> {
	const start = await mustGit(host, path, ["config", startOf(branch)], ctx);
	const base = await git(host, path, ["config", baseKey(branch)], ctx);
	const fork = base.ok ? await git(host, path, ["merge-base", "HEAD", fetchedRef(base.stdout)], ctx) : base;
	return fork.ok && (await isAncestor(host, path, start, fork.stdout, ctx)) ? fork.stdout : start;
}

/** A change's size, and whether it touches a path of `protect` (one a line, as git reads paths). */
export type Size = { readonly files: number; readonly lines: number; readonly protected: readonly string[] };

async function sizeOf(host: MachineHost, path: string, from: string, protect: string, ctx: Context): Promise<Size> {
	const stat = await mustGit(host, path, ["diff", "--shortstat", "--no-renames", from, "HEAD"], ctx);
	const count = (word: string) => Number(new RegExp(`(\\d+) ${word}`).exec(stat)?.[1] ?? 0);
	// A binary file counts no lines, and a long list is cut: both are over any limit.
	const binary = await mustGit(host, path, ["diff", "--numstat", "--no-renames", from, "HEAD"], ctx);
	const lines =
		/^-\t-\t/m.test(binary) || count("files? changed") > 50
			? Number.POSITIVE_INFINITY
			: count("insertion") + count("deletion");
	const paths = protect
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line !== "");
	const touched =
		paths.length === 0
			? ""
			: await mustGit(
					host,
					path,
					["diff", "--name-only", "--no-renames", from, "HEAD", "--", ...paths.map((one) => `:(top,icase)${one}`)],
					ctx,
				);
	return { files: count("files? changed"), lines, protected: touched === "" ? [] : touched.split("\n") };
}

/**
 * Commits what the agent left uncommitted. `refused`: what git said when it took no commit, the repository's own hooks
 * included; else the commit it is at and how much differs from where it started. `mark`: the last line of the newest
 * commit's message, by which a release that holds the change is known, squashed or not.
 */
export async function commitAll(
	host: MachineHost,
	path: string,
	branch: string,
	message: string,
	mark: string,
	ctx: Context,
): Promise<{ readonly refused: string } | { readonly head: string; readonly size: Size }> {
	const on = await mustGit(host, path, ["rev-parse", "--abbrev-ref", "HEAD"], ctx);
	if (on !== branch) throw new Error(`the worktree is on ${on}, not on ${branch}`);
	if ((await mustGit(host, path, ["status", "--porcelain"], ctx)) !== "") {
		await mustGit(host, path, ["add", "-A"], ctx);
		// A pre-commit hook may lint or test: it gets a command's time.
		const committed = await run(host, ["git", "commit", "-m", `${message}\n\n${mark}`], path, COMMAND_MS, ctx);
		if (!committed.ok) return { refused: committed.output };
	}
	const size = await sizeOf(host, path, await forkOf(host, path, branch, ctx), "", ctx);
	if (size.files > 0 && !(await mustGit(host, path, ["log", "-1", "--format=%B"], ctx)).includes(mark)) {
		// The agent committed by itself: only the message changes, so no hook has anything to say.
		const said = await mustGit(host, path, ["log", "-1", "--format=%B"], ctx);
		await mustGit(host, path, ["commit", "--amend", "-q", "--no-verify", "-m", `${said}\n\n${mark}`], ctx);
	}
	return { head: await mustGit(host, path, ["rev-parse", "HEAD"], ctx), size };
}

/** What `prepare` found: the branch is as it was checked and on the base's newest commit, or why not. */
export type Prepared =
	| { readonly kind: "ready"; readonly base: string; readonly target: string; readonly size: Size }
	/** `moved`: the base was; the branch is on top of it now. `changed`: the branch is not what was checked. */
	| { readonly kind: "moved" }
	| { readonly kind: "changed" }
	| { readonly kind: "conflict"; readonly onto: string; readonly output: string }
	| { readonly kind: "blocked"; readonly why: string };

/** Puts `branch` on top of what the remote has now, and measures it against that: never against the agent's word. */
export async function prepare(
	host: MachineHost,
	{ path, branch, head, protect }: { path: string; branch: string; head: string; protect: string },
	ctx: Context,
): Promise<Prepared> {
	if (!(await git(host, path, ["remote", "get-url", REMOTE], ctx)).ok) {
		return { kind: "blocked", why: `The repository has no remote named ${REMOTE} to ship to.` };
	}
	// A rebase a restart cut short.
	await git(host, path, ["rebase", "--abort"], ctx);
	const on = await mustGit(host, path, ["rev-parse", "--abbrev-ref", "HEAD"], ctx);
	if (on !== branch) return { kind: "blocked", why: `The worktree is on ${on}, not on ${branch}.` };
	if ((await mustGit(host, path, ["status", "--porcelain"], ctx)) !== "") return { kind: "changed" };
	const { ok, stdout: base } = await git(host, path, ["config", baseKey(branch)], ctx);
	if (!ok) return { kind: "blocked", why: "This branch was made before Quick fix could ship. Press Fix again." };
	const target = await fetched(host, path, base, GIT_MS, ctx);
	if (target === undefined) return { kind: "blocked", why: `${base} can't be fetched from ${REMOTE}.` };
	if (!(await isAncestor(host, path, target, "HEAD", ctx))) {
		// Commits of the base here that the remote never got are no part of this fix: they don't ship with it.
		const start = await mustGit(host, path, ["config", startOf(branch)], ctx);
		if (!(await isAncestor(host, path, start, target, ctx))) return ahead(base);
		const rebased = await run(host, ["git", "rebase", "-q", target], path, COMMAND_MS, ctx);
		if (!rebased.ok) {
			await git(host, path, ["rebase", "--abort"], ctx);
			return { kind: "conflict", onto: fetchedRef(base), output: rebased.output };
		}
		return { kind: "moved" };
	}
	const start = await mustGit(host, path, ["config", startOf(branch)], ctx);
	if (!(await isAncestor(host, path, start, target, ctx))) return ahead(base);
	if ((await mustGit(host, path, ["rev-parse", "HEAD"], ctx)) !== head) return { kind: "changed" };
	return { kind: "ready", base, target, size: await sizeOf(host, path, target, protect, ctx) };
}

const ahead = (base: string): Prepared => ({
	kind: "blocked",
	why: `${base} on this device has commits that ${REMOTE} doesn't. Push them first: this fix is built on them.`,
});

/** Ships a prepared branch. `retry`: the base moved meanwhile; `link`: the pull request, if one was asked for. */
export async function push(
	host: MachineHost,
	{
		path,
		branch,
		base,
		by,
		title,
		body,
	}: {
		path: string;
		branch: string;
		base: string;
		by: ShipBy;
		title: string;
		body: string;
	},
	ctx: Context,
): Promise<{ readonly refused: string; readonly retry: boolean } | { readonly link: string }> {
	if (by === "base") {
		const pushed = await run(host, ["git", "push", "-q", REMOTE, `HEAD:refs/heads/${base}`], path, COMMAND_MS, ctx);
		if (pushed.ok) return { link: "" };
		return { refused: pushed.output, retry: /non-fast-forward|fetch first/.test(pushed.output) };
	}
	// The branch is this capture's own, so a rebased one replaces it; one somebody else pushed to is left alone.
	const pushed = await run(
		host,
		["git", "push", "-q", "--force-with-lease", REMOTE, `HEAD:refs/heads/${branch}`],
		path,
		COMMAND_MS,
		ctx,
	);
	if (!pushed.ok) return { refused: pushed.output, retry: false };
	if (by === "branch") return { link: "" };
	const open = await run(
		host,
		["gh", "pr", "list", "--head", branch, "--state", "open", "--json", "url", "--jq", ".[0].url // empty"],
		path,
		GIT_MS,
		ctx,
	);
	if (open.ok && open.stdout !== "") return { link: linkIn(open.stdout) };
	const made = await run(
		host,
		["gh", "pr", "create", "--head", branch, "--base", base, "--title", title, "--body", body],
		path,
		GIT_MS,
		ctx,
	);
	if (!made.ok)
		return { refused: `The branch is pushed, but gh opened no pull request.\n${made.output}`, retry: false };
	return { link: linkIn(made.stdout) };
}

const linkIn = (text: string) => /https:\/\/\S+/.exec(text)?.[0] ?? "";

/** Whether `release` (a commit's id) holds a commit marked `mark`. `fetch`: one not here yet may be on the remote. */
export async function holds(
	host: MachineHost,
	folder: string,
	release: string,
	mark: string,
	fetch: boolean,
	ctx: Context,
): Promise<boolean> {
	const known = () => git(host, folder, ["cat-file", "-e", `${release}^{commit}`], ctx);
	if (!(await known()).ok) {
		if (!fetch) return false;
		await run(host, ["git", "fetch", "--no-tags", "-q", REMOTE], folder, GIT_MS, ctx);
		if (!(await known()).ok) return false;
	}
	const found = await git(
		host,
		folder,
		["log", "-1", "--format=%H", "--fixed-strings", `--grep=${mark}`, release],
		ctx,
	);
	return found.ok && found.stdout !== "";
}

/** Runs an owner's command (the setup, the check) in a worktree. */
export const runCommand = (host: MachineHost, command: string, path: string, ctx: Context) =>
	run(host, command, path, COMMAND_MS, ctx);

/** Removes a worktree that holds nothing uncommitted; any other stays where it is. The branch stays always. */
export async function dropWorktree(host: MachineHost, path: string, ctx: Context): Promise<void> {
	await git(host, path, ["worktree", "remove", path], ctx);
}
