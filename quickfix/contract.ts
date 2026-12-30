// The app kind (`io.nesin.quickfix.app`): one of your apps, in the project its fixes are made in. Its settings (the
// repository, the check command, what each kind of capture does), its paired devices and its captures. People only: its
// settings name commands the Pi runs, so changing them is an owner's (checked in the methods). Data only.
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
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { quickfixPlugin } from "./plugin.ts";

/** What the sender says it is; the wire names are FeedbackBee's. */
export const CaptureKind = oneOf("issue", "feature_request", "other");
export type CaptureKind = Static<typeof CaptureKind>;

/** What happens to a capture: kept in the list, or worked on until its branch passes the checks. */
export const Action = oneOf("save", "fix");
export type Action = Static<typeof Action>;

/** Where a capture stands. */
export const CaptureState = oneOf("saved", "queued", "working", "needs_you", "ready", "failed", "dismissed");
export type CaptureState = Static<typeof CaptureState>;

/** An app's settings. `folder`: its repository on This device. An empty command is not run. */
export const Settings = obj({
	folder: str({ max: 1_000 }),
	base: str({ max: 200 }),
	setup: str({ max: 2_000 }),
	check: str({ max: 2_000 }),
	instructions: str({ max: 4_000 }),
	host: str({ max: 253 }),
	onIssue: Action,
	onRequest: Action,
	onOther: Action,
});
export type Settings = Static<typeof Settings>;

/** What an app starts with: bugs are fixed, everything else is kept for you. */
export const FIRST_SETTINGS: Settings = {
	folder: "",
	base: "",
	setup: "",
	check: "",
	instructions: "",
	host: "",
	onIssue: "fix",
	onRequest: "save",
	onOther: "save",
};

/** A paired device as people see it: never its token. */
export const Device = obj({ id: str(), name: str(), pairedAt: EpochMs, seenAt: EpochMs });
export type Device = Static<typeof Device>;

/** A capture as the list shows it. */
export const Capture = obj({
	id: str(),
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
	session: union([SessionId, nul()]),
});
export type Capture = Static<typeof Capture>;

/** The most captures the list shows, newest first. */
export const SHOWN = 100;

/** An app's one view. */
export const AppView = quickfixPlugin.view("app");

/** An app that sends to this Pi. */
export const AppKind = quickfixPlugin.thing("app", {
	version: 1,
	make: { atLeast: admin, for: "people" },
	state: { settings: Settings, devices: arr(Device), captures: arr(Capture) },
	methods: {
		/** Replaces the settings. */
		configure: method(Settings),
		/** A one-time code a device trades for its token within ten minutes. */
		pair: method(obj({ name: str({ min: 1, max: 80 }) }), obj({ code: str(), until: EpochMs })),
		/** Takes a device's token back. */
		unpair: method(obj({ device: str() })),
		/** Starts (or starts again) work on a capture. */
		fix: method(obj({ capture: str() })),
		/** Closes a capture: stops its agent. Its branch stays. */
		dismiss: method(obj({ capture: str() })),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			for: "people",
			gives: ["settings", "devices", "captures"],
			atLeast: viewer,
		},
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["read", "configure", "pair", "unpair", "fix", "dismiss"],
			atLeast: admin,
		},
	},
});

/** How an agent's report reads: done, or it can't go on without you. */
export const Outcome = oneOf("ready", "question", "cannot");
export type Outcome = Static<typeof Outcome>;

/** Takes a session's agent's report; the server knows which session calls. */
export const Reports = quickfixPlugin.remote("reports", {
	version: 1,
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
