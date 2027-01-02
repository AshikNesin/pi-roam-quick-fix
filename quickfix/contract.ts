// The app kind (`io.nesin.quickfix.app`): the Pi's one Quick fix, seeded when the plugin registers. It holds every
// project that sends here, each with its settings (the repository, the check command, what each kind of capture does),
// the paired devices and the captures of all of them. People only: a project's settings name commands the Pi runs, so
// changing them is an owner's (checked in the methods). Data only.
//
// Up to 0.6.0 an app was made in each project. Those are things of this kind still: each shows the same one Quick fix,
// and what they held are projects here, under the ids their tags name.
import {
	admin,
	arr,
	EpochMs,
	int,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
	union,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { quickfixPlugin } from "./plugin.ts";

/** What the sender says it is; the wire names are FeedbackBee's. */
export const CaptureKind = oneOf("issue", "feature_request", "other");
export type CaptureKind = Static<typeof CaptureKind>;

/**
 * What happens to a capture: kept in the list; planned, with nothing changed until you say go; worked on until its
 * branch passes the checks; or that, then shipped too while it is within the app's limits.
 */
export const Action = oneOf("save", "plan", "fix", "ship");
export type Action = Static<typeof Action>;

/** Where a capture stands. */
export const CaptureState = oneOf(
	"saved",
	"queued",
	"working",
	"plan",
	"needs_you",
	"ready",
	"shipping",
	"shipped",
	"confirmed",
	"failed",
	"dismissed",
);
export type CaptureState = Static<typeof CaptureState>;

/** What shipping does: opens a pull request, pushes the branch alone, or pushes the change to the base branch. */
export const ShipBy = oneOf("pull", "branch", "base");
export type ShipBy = Static<typeof ShipBy>;

/**
 * What a paired device may do. `send`: send, and read where its captures stand. `talk`: also read what the agent told
 * you, answer it and approve a plan. `ship`: also ship a change within the limits.
 */
export const Devices = oneOf("send", "talk", "ship");
export type Devices = Static<typeof Devices>;

/**
 * A project's settings. `folder`: its repository on This device. An empty command is not run. `maxLines` and `protect`
 * (paths, one a line, as git reads them) bound what ships without you on this Pi. `site`: the web app's address, where
 * one-time links open.
 */
export const Settings = obj({
	folder: str({ max: 1_000 }),
	base: str({ max: 200 }),
	setup: str({ max: 2_000 }),
	check: str({ max: 2_000 }),
	instructions: str({ max: 4_000 }),
	host: str({ max: 253 }),
	site: str({ max: 500 }),
	onIssue: Action,
	onRequest: Action,
	onOther: Action,
	shipBy: ShipBy,
	maxLines: int({ min: 1, max: 10_000 }),
	protect: str({ max: 4_000 }),
	devices: Devices,
});
export type Settings = Static<typeof Settings>;

/** What a first project starts with: bugs are fixed, improvements planned, notes kept, and nothing ships by itself. */
export const FIRST_SETTINGS: Settings = {
	folder: "",
	base: "",
	setup: "",
	check: "",
	instructions: "",
	host: "",
	site: "",
	onIssue: "fix",
	onRequest: "plan",
	onOther: "save",
	shipBy: "pull",
	maxLines: 20,
	// What runs the checks, deploys, or changes stored data.
	protect: [".github", "package.json", "*lock*", "*migrations*", "*auth*", ".env*"].join("\n"),
	devices: "send",
};

/** A paired device as people see it: never its token. */
export const Device = obj({ id: str(), name: str(), pairedAt: EpochMs, seenAt: EpochMs });
export type Device = Static<typeof Device>;

/**
 * A project that sends here: the Coding project its fixes' sessions are made in, and its settings. `id` is what a web
 * app's tag names with `data-app`.
 */
export const Project = obj({ id: str(), workspace: WorkspaceId, name: str(), settings: Settings });
export type Project = Static<typeof Project>;

/** A capture as the list shows it. `project`: the id of the one it was sent to. */
export const Capture = obj({
	id: str(),
	project: str(),
	at: EpochMs,
	kind: CaptureKind,
	text: str(),
	url: str(),
	version: str(),
	device: str(),
	images: int({ min: 0 }),
	state: CaptureState,
	/** What the agent said, or why it stopped. */
	note: str(),
	branch: str(),
	/** How large the change is, such as `2 files, 14 lines`. */
	size: str(),
	/** The pull request it shipped in. */
	link: str(),
	session: union([SessionId, nul()]),
});
export type Capture = Static<typeof Capture>;

/** The most captures the list shows, newest first. */
export const SHOWN = 100;

/** Quick fix's one view. */
export const AppView = quickfixPlugin.view("app");

/** The Pi's Quick fix: one, made with the plugin. */
export const AppKind = quickfixPlugin.thing("app", {
	version: 4,
	seed: { name: "Quick fix", input: {} },
	state: { projects: arr(Project), devices: arr(Device), captures: arr(Capture) },
	methods: {
		/**
		 * Adds a project: fixes for it are made in sessions of `workspace`, in the folder that project starts its sessions
		 * in. How captures are handled and shipped starts as a project that is there has it.
		 */
		add: method(obj({ workspace: WorkspaceId, name: str({ min: 1, max: 200 }) }), obj({ project: str() })),
		/** Takes a project out: stops its agents and forgets its captures. Its branches and worktrees stay. */
		remove: method(obj({ project: str() })),
		/** Replaces a project's name and settings. */
		configure: method(obj({ project: str(), name: str({ min: 1, max: 200 }), settings: Settings })),
		/**
		 * A one-time link that pairs what opens it within ten minutes, in the web app at `site`; with no `site` it is only
		 * for `curl`. With no `name` the device is named after its browser. `project`: where what it sends goes when it
		 * names none.
		 */
		pair: method(
			obj({ project: str(), name: str({ max: 80 }), site: str({ max: 500 }) }),
			obj({ link: str(), until: EpochMs }),
		),
		/** Takes a device's token back. */
		unpair: method(obj({ device: str() })),
		/** Starts (or starts again) work on a capture. */
		fix: method(obj({ capture: str() })),
		/** Answers the agent, or asks it for more, in the capture's own session. */
		reply: method(obj({ capture: str(), text: str({ min: 1, max: 5_000 }) })),
		/** Lets the agent make the change it planned. */
		approve: method(obj({ capture: str() })),
		/** Ships a ready change, whatever its size. */
		ship: method(obj({ capture: str() })),
		/** The shipped change works: the capture is over. */
		confirm: method(obj({ capture: str() })),
		/** Closes a capture: stops its agent. Its branch stays. */
		dismiss: method(obj({ capture: str() })),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			for: "people",
			gives: ["projects", "devices", "captures"],
			atLeast: viewer,
		},
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: [
				"read",
				"add",
				"remove",
				"configure",
				"pair",
				"unpair",
				"fix",
				"reply",
				"approve",
				"ship",
				"confirm",
				"dismiss",
			],
			atLeast: admin,
		},
	},
});

/** How an agent's report reads: done, a plan to approve, or it can't go on without you. */
export const Outcome = oneOf("ready", "plan", "question", "cannot");
export type Outcome = Static<typeof Outcome>;

/** Takes a session's agent's report; the server knows which session calls. */
export const Reports = quickfixPlugin.remote("reports", {
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		report: method(obj({ outcome: Outcome, summary: str({ min: 1, max: 4_000 }) }), obj({ taken: str() })),
	},
});

/** The agent's one tool. */
export const REPORT_TOOL = "io__nesin__quickfix__report";

/** Fields a sender may leave out. */
export const Context = obj({
	url: opt(str()),
	version: opt(str()),
	os: opt(str()),
	element: opt(str()),
	diagnostics: opt(str()),
});
export type Context = Static<typeof Context>;
