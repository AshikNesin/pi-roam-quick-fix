// What a person does with a capture under way, from this Pi or from a paired device: each answers what changes, or
// `undefined` when the capture isn't where that makes sense. The runner does the rest.
import { answerOf, GO, SHIPPING } from "./runner.ts";
import type { CaptureRow, Patch } from "./store.ts";

/** The agent hears `ask`: the round starts over, its limits with it. */
const asked = (row: CaptureRow, ask: string): Patch => ({
	state: "working",
	step: "say",
	ask,
	turn: row.turn + 1,
	outcome: "",
	reminded: 0,
	failures: 0,
	ship: "",
	// Nothing of the round before: a device reads no old answer as the new one.
	said: "",
});

/** An answer, or more to do: also once it shipped and is still broken. */
export function replied(row: CaptureRow, text: string): Patch | undefined {
	const open = ["plan", "needs_you", "ready", "shipped"].includes(row.state);
	return open && row.session !== null ? asked(row, answerOf(row, text)) : undefined;
}

export const approved = (row: CaptureRow): Patch | undefined =>
	row.state === "plan" && row.session !== null ? { ...asked(row, GO), approved: 1 } : undefined;

/** `by`: a device ships within the limits only. */
export const shipped = (row: CaptureRow, by: "owner" | "device"): Patch | undefined =>
	row.state === "ready" ? { ...SHIPPING, ship: by } : undefined;

/** Its worktree goes; the branch stays. */
export const confirmed = (row: CaptureRow): Patch | undefined =>
	row.state === "shipped" ? { state: "confirmed", step: "clean" } : undefined;
