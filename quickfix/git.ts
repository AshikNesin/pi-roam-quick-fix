// A capture's worktree and the commands the plugin itself runs there: git, the setup and the check. The plugin runs
// them, never the agent's word for them.
import type { Context } from "@earendil-works/pi-roam/v1";
import type { MachineHost } from "@earendil-works/pi-roam/v1/server/environments";

/** What of a command's output is kept: its end, where the errors are. */
const TAIL = 6_000;
const GIT_MS = 60_000;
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
		await mustGit(host, folder, ["worktree", "add", "-b", branch, path, from], ctx);
	} else if ((await git(host, path, ["config", startOf(branch)], ctx)).ok) return;
	// Where it started, kept in the repository's own config: the base may move on meanwhile.
	const start = await mustGit(host, path, ["rev-parse", "HEAD"], ctx);
	await mustGit(host, folder, ["config", startOf(branch), start], ctx);
}

/** Puts back the tracked files a setup command changed (a lockfile, say): they are no part of the fix. */
export const restore = (host: MachineHost, path: string, ctx: Context) =>
	mustGit(host, path, ["reset", "--hard", "-q"], ctx);

/**
 * Commits what the agent left uncommitted. `refused`: what git said when it took no commit, the repository's own hooks
 * included; `changed`: whether the branch differs from where it started.
 */
export async function commitAll(
	host: MachineHost,
	path: string,
	branch: string,
	message: string,
	ctx: Context,
): Promise<{ readonly refused: string } | { readonly changed: boolean }> {
	const on = await mustGit(host, path, ["rev-parse", "--abbrev-ref", "HEAD"], ctx);
	if (on !== branch) throw new Error(`the worktree is on ${on}, not on ${branch}`);
	if ((await mustGit(host, path, ["status", "--porcelain"], ctx)) !== "") {
		await mustGit(host, path, ["add", "-A"], ctx);
		// A pre-commit hook may lint or test: it gets a command's time.
		const committed = await run(host, ["git", "commit", "-m", message], path, COMMAND_MS, ctx);
		if (!committed.ok) return { refused: committed.output };
	}
	const start = await mustGit(host, path, ["config", startOf(branch)], ctx);
	return { changed: (await mustGit(host, path, ["diff", "--name-only", start, "HEAD"], ctx)) !== "" };
}

/** Runs an owner's command (the setup, the check) in a worktree. */
export const runCommand = (host: MachineHost, command: string, path: string, ctx: Context) =>
	run(host, command, path, COMMAND_MS, ctx);

/** Removes a worktree that holds nothing uncommitted; any other stays where it is. The branch stays always. */
export async function dropWorktree(host: MachineHost, path: string, ctx: Context): Promise<void> {
	await git(host, path, ["worktree", "remove", path], ctx);
}
