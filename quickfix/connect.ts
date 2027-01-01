// Connecting a browser, as the server and the pages share it: where the approval is, what its address carries, and how a
// site and a browser are named. A request is in the address alone: before an owner approves, nothing of it is stored.
import { arr, method, obj, Server, str } from "@earendil-works/pi-roam/v1";
import { quickfixPlugin } from "./plugin.ts";

/** How long a one-time link works, and how long a browser waits for an approval. */
export const LINK_MS = 10 * 60_000;

/** What stands before a one-time link's secret. */
export const LINK_HASH = "#quickfix=";

/**
 * The approval, over Pi Roam's start page: `/?modal=<this>/<challenge>/<when it was asked>/<the site's origin>`, then
 * `/<app>` when the web app's tag names its app.
 */
export const ConnectRoute = quickfixPlugin.modalRoute("connect");

/** The hash of the secret the asking browser keeps. */
export const CHALLENGE = /^[0-9a-f]{64}$/;

/** An app's id as a tag's `data-app` names it. */
export const APP = /^[\w-]{1,64}$/;

/** What a web app asks an owner, `app` being the one its tag names (`""`: none); `undefined`: its address can't be read. */
export type Asked =
	| { readonly challenge: string; readonly at: number; readonly origin: string; readonly app: string }
	| undefined;

/** `text` as the origin of a web page, only when it is written as one: no path, no other scheme. */
export function siteOrigin(text: string): string | undefined {
	if (!URL.canParse(text)) return undefined;
	const { protocol, origin } = new URL(text);
	return (protocol === "https:" || protocol === "http:") && origin === text ? origin : undefined;
}

/** A web app's address as it is kept: its origin and path. `undefined` for one no browser opens as a page. */
export function siteAddress(text: string): string | undefined {
	const typed = text.trim();
	const local = /^(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/i.test(typed);
	const full = typed.includes("://") ? typed : `${local ? "http" : "https"}://${typed}`;
	if (!URL.canParse(full)) return undefined;
	const { protocol, origin, pathname, username, password } = new URL(full);
	if ((protocol !== "https:" && protocol !== "http:") || username !== "" || password !== "") return undefined;
	// The address also stands in a quoted shell command.
	return `${origin}${pathname.replaceAll("'", "%27")}`;
}

export const askedRoute = {
	parse: (segments: readonly string[]) => {
		const [challenge = "", at = "", site = "", app = "", ...rest] = segments;
		const origin = siteOrigin(site);
		// Whatever somebody put into a link: nothing of it is used unless all of it reads.
		const good =
			CHALLENGE.test(challenge) &&
			/^\d{1,15}$/.test(at) &&
			origin !== undefined &&
			(app === "" || APP.test(app)) &&
			rest.length === 0;
		return { value: (good ? { challenge, at: Number(at), origin, app } : undefined) as Asked, inner: [] };
	},
	format: (asked: Asked) =>
		asked === undefined
			? []
			: [asked.challenge, String(asked.at), asked.origin, ...(asked.app === "" ? [] : [asked.app])],
};

const BROWSERS: readonly (readonly [RegExp, string])[] = [
	[/\bEdg(e|A|iOS)?\//, "Edge"],
	[/\bOPR\//, "Opera"],
	[/\bSamsungBrowser\//, "Samsung Internet"],
	[/\bFirefox\/|\bFxiOS\//, "Firefox"],
	[/\bCriOS\/|Chrome\//, "Chrome"],
	[/\bSafari\//, "Safari"],
	[/^curl\//, "curl"],
];
const SYSTEMS: readonly (readonly [RegExp, string])[] = [
	[/\bAndroid\b/, "Android"],
	[/\biPhone\b/, "iPhone"],
	[/\biPad\b/, "iPad"],
	[/\bCrOS\b/, "ChromeOS"],
	[/\bMac OS X\b|\bMacintosh\b/, "Mac"],
	[/\bWindows\b/, "Windows"],
	[/\bLinux\b/, "Linux"],
];

/** A browser's name by its `User-Agent`, such as `Chrome on Mac`: only ever shown. */
export function browserName(agent: string): string {
	const named = [BROWSERS, SYSTEMS].map((names) => names.find(([pattern]) => pattern.test(agent))?.[1]);
	return named.filter((name) => name !== undefined).join(" on ") || "Device";
}

/** An app a browser can be connected to. */
export const Connectable = obj({ app: str(), name: str(), site: str() });

/** Approves browsers. An owner's alone (its admission), as pairing is. */
export const Connect = quickfixPlugin.remote("connect", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		apps: method(obj({}), arr(Connectable)),
		/**
		 * Lets the browser that holds the secret behind `challenge` in, on `origin`. `grant` goes to that origin alone, and
		 * is worth nothing without the secret; `back` is where to bring it when the page that asked can't be reached.
		 */
		approve: method(
			obj({ app: str(), name: str({ min: 1, max: 80 }), origin: str({ max: 300 }), challenge: str({ max: 64 }) }),
			obj({ grant: str(), back: str() }),
		),
	},
});
