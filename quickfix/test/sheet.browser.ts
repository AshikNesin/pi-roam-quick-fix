// The sheet in a real browser, on an app of another origin with a strict content security policy.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, type RequestListener } from "node:http";
import { createServer as createSecureServer } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as CONTEXT } from "@earendil-works/pi-roam/v1";
import { MySignIns } from "@earendil-works/pi-roam/v1/sign-in";
import { type PagePerson, person } from "@earendil-works/pi-roam/v1/testing";
import { type Browser, type BrowserContext, chromium, type Page } from "playwright-core";
import { quickfixPlugin } from "../plugin.ts";
import { WIDGET } from "../widget.ts";
import { git, reports, shell, type World, world } from "./world.ts";

const COMMA = "Prices of a thousand and more have a comma now.";
const SYSTEM = process.platform === "darwin" ? "Mac" : process.platform === "win32" ? "Windows" : "Linux";
let w: World;
let browser: Browser;
let page: Page;
let url: string;
let pi: string;
let release = "0000000";

const serve: RequestListener = (request, response) => {
	if (request.url === "/quickfix.js") {
		response.setHeader("content-type", "text/javascript; charset=utf-8");
		return void response.end(WIDGET);
	}
	const own = request.url!.startsWith("/own");
	// The app its tag names, for the pages that name one.
	const named = new URL(request.url!, "http://shop").searchParams.get("app");
	if (request.url!.startsWith("/broken")) return void response.writeHead(500).end();
	response.setHeader("content-type", "text/html");
	response.setHeader(
		"content-security-policy",
		`default-src 'self'; script-src 'self' ${pi} 'nonce-a'; connect-src 'self' ${pi}; img-src 'self' blob:`,
	);
	response.end(`<!doctype html><title>Shop</title><h1>Your cart</h1><p data-testid="total">$1242</p>
<input aria-label="Card number" value="4111 1111"><button>Pay</button>
<script nonce="a">setTimeout(() => { throw new Error("rate is undefined") }, 50); fetch("/broken?secret=1")</script>
<script src="${own ? "/quickfix.js" : pi + quickfixPlugin.route("quickfix.js")}" ${own ? `data-pi="${pi}"` : ""} data-release="${release}" ${named === null ? "" : `data-app="${named}"`} async></script>`);
};
const shop = createServer(serve);

before(async () => {
	w = await world(
		[
			reports("plan", "Format prices in one place."),
			"Waiting.",
			shell("printf '1,242\\n' > price.txt"),
			reports("ready", COMMA),
			"Done.",
		],
		{ check: "grep -qx '1,242' price.txt", onIssue: "plan", devices: "ship", shipBy: "base" },
		{ remote: true },
	);
	pi = `http://127.0.0.1:${w.t.port}`;
	await new Promise<void>((resolve) => shop.listen(0, "127.0.0.1", resolve));
	url = `http://localhost:${(shop.address() as AddressInfo).port}/cart?user=7`;
	browser = await launch();
	page = await (await fresh()).newPage();
});
after(async () => {
	await browser?.close();
	shop.close();
	await w?.close();
});

function launch(args: string[] = []): Promise<Browser> {
	const executablePath = process.env.CHROMIUM_BIN;
	return chromium.launch({ args, ...(executablePath === undefined ? { channel: "chrome" } : { executablePath }) });
}

/** A browser of its own: nothing stored, nobody signed in. */
async function fresh(): Promise<BrowserContext> {
	const context = await browser.newContext();
	context.setDefaultTimeout(10_000);
	return context;
}

/** Signs `context` in to Pi Roam, as a person does on another device. */
async function signIn(context: BrowserContext, who: PagePerson = w.owner): Promise<Page> {
	const link = await w.as(who, async (ctx) => (await ctx.get(MySignIns, {})).linkDevice({ origin: pi }, ctx));
	const tab = await context.newPage();
	await tab.goto(link.url);
	await tab.waitForURL((at) => at.pathname !== "/_pi-roam/sign-in/link/");
	return tab;
}

/** Opens the sheet to connect and presses Connect; answers the approval's tab. */
async function ask(from: Page, at = url): Promise<Page> {
	await from.goto(`${at}#quickfix`);
	const opened = from.waitForEvent("popup");
	await from.getByRole("button", { name: "Connect", exact: true }).click();
	return opened;
}

const connected = (tab: Page) => tab.getByText("This browser is connected.").waitFor();
const devices = () => w.holding(async (held) => held.devices.value.map(({ name }) => name));
const stored = (tab: Page) => tab.evaluate(() => Object.keys(localStorage).filter((key) => /^quickfix http/.test(key)));

describe("connecting a browser", () => {
	it("takes one press in each tab, and nothing by opening the approval", async () => {
		const context = await fresh();
		await (await signIn(context)).close();
		const app = await context.newPage();
		const approval = await ask(app);
		await approval.getByText("Shop web").waitFor();
		await approval.getByText(new URL(url).origin, { exact: true }).waitFor();
		assert.equal(await approval.getByRole("textbox", { name: "Device name" }).inputValue(), `Chrome on ${SYSTEM}`);
		await approval.reload();
		await approval.getByRole("textbox", { name: "Device name" }).fill("Desk");
		assert.deepEqual(await devices(), []);
		const closed = approval.waitForEvent("close");
		await approval.getByRole("button", { name: "Approve" }).click();
		await closed;
		await connected(app);
		assert.deepEqual(await devices(), ["Desk"]);
		assert.equal(new URL(app.url()).hash, "");
		await context.close();
	});

	it("comes back to the approval after signing in, then to the app", async () => {
		const context = await fresh();
		const app = await context.newPage();
		const approval = await ask(app);
		await approval
			.getByText(/signed out/i)
			.first()
			.waitFor();
		const tab = await signIn(context);
		await tab.getByRole("button", { name: "Approve" }).click();
		await connected(tab);
		assert.equal(new URL(tab.url()).origin, new URL(url).origin);
		assert.equal(new URL(tab.url()).hash, "");
		// The tab that asked is connected too.
		await connected(app);
		await context.close();
	});

	it("says it was denied, and asks again", async () => {
		const context = await fresh();
		await (await signIn(context)).close();
		const app = await context.newPage();
		await (await ask(app)).getByRole("button", { name: "Deny" }).click();
		await app.getByText("It was denied in Pi Roam.").waitFor();
		assert.deepEqual(await stored(app), []);
		const opened = app.waitForEvent("popup");
		await app.getByRole("button", { name: "Connect", exact: true }).click();
		await (await opened).getByRole("button", { name: "Approve" }).click();
		await connected(app);
		await context.close();
	});

	it("gives a stranger nothing when an owner approves the link they sent", async () => {
		const before = await devices();
		const stranger = await fresh();
		const theirs = await stranger.newPage();
		const link = (await ask(theirs)).url();
		assert.match(link, /modal=io\.nesin\.quickfix\.connect/);
		const context = await fresh();
		const owner = await signIn(context);
		await owner.goto(link);
		await owner.getByRole("button", { name: "Approve" }).click();
		await owner.getByText("That approval was for another browser").waitFor();
		await theirs.waitForTimeout(500);
		assert.deepEqual([await stored(theirs), await stored(owner), await devices()], [[], [], before]);
		await stranger.close();
		await context.close();
	});

	it("shows a person who is no owner no way to approve", async () => {
		const context = await fresh();
		await (
			await signIn(context, await person(w.t, { name: "Ann", in: [w.project], role: "admin" }, CONTEXT))
		).close();
		const approval = await ask(await context.newPage());
		await approval.getByText("Only an owner of this Pi can do that.").waitFor();
		assert.equal(await approval.getByRole("button", { name: "Approve" }).count(), 0);
		await context.close();
	});

	it("goes on when the browser opens no tab, and when the Pi was away", async () => {
		const context = await fresh();
		await (await signIn(context)).close();
		const app = await context.newPage();
		await app.addInitScript(() => {
			window.open = () => null;
		});
		await app.route(`${pi}/**/connect`, (route) => route.abort());
		await app.goto(`${url}#quickfix`);
		await app.getByText("Your Pi isn't reachable.").waitFor();
		await app.unroute(`${pi}/**/connect`);
		await app.getByRole("button", { name: "Try again" }).click();
		await app.getByRole("button", { name: "Connect", exact: true }).click();
		const opened = context.waitForEvent("page");
		await app.getByRole("link", { name: "Open the approval in Pi Roam" }).click();
		await (await opened).getByRole("button", { name: "Approve" }).click();
		await connected(app);
		await context.close();
	});

	it("opens a one-time link from Pi Roam on another device, once", async () => {
		const context = await fresh();
		const pages = await signIn(context);
		await pages.goto(`${pi}/at/w/${w.project}/t/${w.app}`);
		await pages.getByRole("textbox", { name: "Web app address" }).fill(url);
		await pages.getByRole("button", { name: "Pair a device" }).click();
		const link = await pages.getByRole("textbox", { name: "One-time link" }).inputValue();
		assert.ok(link.startsWith(`${url.split("?")[0]}#quickfix=`));
		const phone = await (await fresh()).newPage();
		await phone.goto(link);
		await connected(phone);
		assert.equal(new URL(phone.url()).hash, "");
		// Taken: it is gone from the page.
		await pages.getByRole("textbox", { name: "One-time link" }).waitFor({ state: "detached" });
		const late = await (await fresh()).newPage();
		await late.goto(link);
		await late.getByText("That link was used already.").waitFor();
		await late.getByRole("button", { name: "Connect", exact: true }).waitFor();
		for (const one of [context, phone.context(), late.context()]) await one.close();
	});
});

it("shows a QR code only where another device reaches the Pi", async () => {
	const context = await fresh();
	const pages = await signIn(context);
	const make = async () => {
		await pages.goto(`${pi}/at/w/${w.project}/t/${w.app}`);
		await pages.getByRole("textbox", { name: "Web app address" }).fill("https://shop.example.com");
		await pages.getByRole("button", { name: "Pair a device" }).click();
		await pages.getByRole("textbox", { name: "One-time link" }).waitFor();
	};
	const code = pages.getByRole("img", { name: "The link as a QR code" });
	const host = (name: string) => w.holding((held, ctx) => held.configure({ ...held.settings.value, host: name }, ctx));
	await make();
	await pages.getByText(`Other devices can't reach your Pi at ${pi}`).waitFor();
	assert.deepEqual([await code.count(), await pages.getByText("on the other device").count()], [0, 0]);
	await host("fix.example.com");
	await make();
	await pages.getByText("Open it on the other device.").waitFor();
	await code.waitFor();
	await host("");
	await context.close();
});

/** Chrome guards this computer only from pages that come from elsewhere: it is told that this one does. */
describe("an https app, with the Pi on http on this computer", () => {
	let secure: ReturnType<typeof createSecureServer>;
	let chrome: Browser;
	let site: string;
	before(async () => {
		const folder = await mkdtemp(join(tmpdir(), "quickfix-tls-"));
		const [key, cert] = [join(folder, "key.pem"), join(folder, "cert.pem")];
		const make = "req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=shop.example.com";
		execFileSync("openssl", [...make.split(" "), "-keyout", key, "-out", cert], { stdio: "ignore" });
		secure = createSecureServer({ key: await readFile(key), cert: await readFile(cert) }, serve);
		await rm(folder, { recursive: true });
		await new Promise<void>((resolve) => secure.listen(0, "127.0.0.1", resolve));
		const { port } = secure.address() as AddressInfo;
		site = `https://shop.example.com:${port}`;
		chrome = await launch([
			"--host-resolver-rules=MAP shop.example.com 127.0.0.1",
			`--ip-address-space-overrides=127.0.0.1:${port}=public`,
		]);
	});
	after(async () => {
		await chrome?.close();
		secure?.close();
	});
	const visitor = async (allowed: boolean) => {
		const context = await chrome.newContext({ ignoreHTTPSErrors: true });
		context.setDefaultTimeout(10_000);
		if (allowed) await context.grantPermissions(["local-network-access"], { origin: site });
		return context;
	};

	it("connects once the browser allows it, by approval and by link", async () => {
		const context = await visitor(true);
		await (await signIn(context)).close();
		const app = await context.newPage();
		const approval = await ask(app, `${site}/cart`);
		await approval.getByText(site, { exact: true }).waitFor();
		const closed = approval.waitForEvent("close");
		await approval.getByRole("button", { name: "Approve" }).click();
		await closed;
		await connected(app);
		assert.equal(new URL(app.url()).hash, "");
		const { link } = await w.holding((held, ctx) => held.pair({ name: "Second", site: `${site}/cart` }, ctx));
		const other = await (await visitor(true)).newPage();
		await other.goto(link);
		await connected(other);
		assert.equal(new URL(other.url()).hash, "");
		for (const one of [context, other.context()]) await one.close();
	});

	it("comes back over https after signing in", async () => {
		const context = await visitor(true);
		const app = await context.newPage();
		await ask(app, `${site}/cart`);
		const tab = await signIn(context);
		await tab.getByRole("button", { name: "Approve" }).click();
		await connected(tab);
		assert.equal(new URL(tab.url()).origin, site);
		await connected(app);
		await context.close();
	});

	it("says what to allow when the browser doesn't", async () => {
		const context = await visitor(false);
		const app = await context.newPage();
		await app.goto(`${site}/own#quickfix`);
		await app.getByText("Your Pi isn't reachable.").waitFor();
		await app.getByText(/access other apps on this device.*allow it/).waitFor();
		await context.grantPermissions(["local-network-access"], { origin: site });
		await app.getByRole("button", { name: "Try again" }).click();
		await app.getByRole("button", { name: "Connect", exact: true }).waitFor();
		await context.close();
	});
});

it("goes from a picked element to a shipped change the app runs", async () => {
	const button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
	await page.goto(url);
	await page.waitForLoadState("networkidle");
	assert.equal(await page.locator("quick-fix").count(), 0, "a visitor sees nothing");

	const { link } = await w.holding((held, ctx) => held.pair({ name: "Chrome", site: url }, ctx));
	await page.goto(link);
	await page.getByText("This browser is connected.").waitFor();
	assert.equal(new URL(page.url()).hash, "");
	await page.goto(url);
	await page.reload();
	await page.waitForLoadState("networkidle");

	// The Pi is away while it is sent, and the page is left before it is back.
	await button("Quick fix").click();
	await page.route(`${pi}/**`, (route) => route.abort());
	const total = (await page.getByTestId("total").boundingBox())!;
	await page.mouse.click(total.x + 5, total.y + 5);
	await page.getByLabel("What is wrong?").fill("The total has no comma");
	await button("Send").click();
	await page.getByText("This waits in this browser").waitFor();
	await page.goto("about:blank");
	await page.unroute(`${pi}/**`);
	await page.goto(url);
	await w.reaches("plan");
	const { items } = await w.captures();
	assert.equal(items.length, 1);
	const { context } = items[0]!;
	assert.equal(context.url, url.split("?")[0]);
	assert.deepEqual(JSON.parse(context.element!), { selector: '[data-testid="total"]', text: "$1242" });
	assert.match(context.diagnostics!, /rate is undefined/);
	assert.match(context.diagnostics!, /500 .*\/broken"/);
	assert.doesNotMatch(JSON.stringify(context), /4111|user=7|secret/);

	await page.reload();
	await button(/1 for you/).click();
	await page.getByText("Format prices in one place.").waitFor();
	await button("Go ahead").click();
	await button("Ship it").click({ timeout: 25_000 });
	await page.getByText("It shows here once").waitFor({ timeout: 25_000 });
	release = git(w.remote, "rev-parse", "main");
	await page.goto(url);
	await button("Is it fixed?").click();
	await button("It works").click();
	await w.reaches("confirmed");
});

describe("two apps at one address", () => {
	let admin: World["app"];
	/** The shop's page as the one whose tag names `app`. */
	const tagged = (app: string) => `${url.split("?")[0]}?app=${app}`;
	const button = (tab: Page, name: string) => tab.getByRole("button", { name, exact: true });
	before(async () => {
		admin = await w.another("Shop admin");
		await w.holding(
			(held, ctx) => held.configure({ ...held.settings.value, onIssue: "save" }, ctx),
			w.owner,
			w.project,
			admin,
		);
	});

	it("connects once for both, and sends to the one each tag names", async () => {
		const context = await fresh();
		await (await signIn(context)).close();
		const tab = await context.newPage();
		const before = (await w.captures()).items.length;
		// The tag names the app: there is nothing to choose, with two on the Pi.
		const approval = await ask(tab, tagged(w.app));
		await approval.getByText("Shop web", { exact: true }).waitFor();
		assert.equal(await approval.getByText("Choose").count(), 0);
		await approval.getByText("for every app on this Pi").waitFor();
		await approval.getByRole("button", { name: "Approve" }).click();
		await connected(tab);
		// The other app at this address asks for nothing more.
		await tab.goto(tagged(admin));
		await button(tab, "Quick fix").click();
		await button(tab, "Skip").click();
		await tab.getByLabel("What is wrong?").fill("The users table is empty");
		await button(tab, "Send").click();
		await tab.getByText("Saved").first().waitFor();
		assert.deepEqual(
			(await w.captures(admin)).items.map(({ text }) => text),
			["The users table is empty"],
		);
		assert.equal((await w.captures()).items.length, before);
		assert.equal((await stored(tab)).length, 1);
		// The first app's page shows nothing of it.
		await tab.goto(`${tagged(w.app)}#quickfix`);
		await tab.getByRole("dialog").waitFor();
		await tab.waitForLoadState("networkidle");
		assert.equal(await tab.getByText("The users table is empty").count(), 0);
		await context.close();
	});

	it("asks a browser that was paired with one app only to connect once more", async () => {
		const context = await fresh();
		await (await signIn(context)).close();
		const tab = await context.newPage();
		await tab.goto(url);
		const key = `quickfix ${pi}${quickfixPlugin.route("api/v1/")}`;
		await tab.evaluate(([name, value]) => localStorage.setItem(name!, value!), [key, await w.pair("Before")]);
		// As the Pi answers a device from before 0.5.0 that names another app.
		const refusal = { code: "WRONG_APP", message: "This device is paired with one app only. Connect it again." };
		await tab.route(`${pi}/**/feedback?*`, (route) =>
			route.fulfill({
				status: 403,
				contentType: "application/json",
				headers: { "access-control-allow-origin": "*" },
				body: JSON.stringify({ success: false, error: refusal }),
			}),
		);
		await tab.goto(`${tagged(admin)}#quickfix`);
		await tab.getByText("This browser was connected to one app only.").waitFor();
		await tab.unroute(`${pi}/**/feedback?*`);
		const opened = tab.waitForEvent("popup");
		await button(tab, "Connect").click();
		await (await opened).getByRole("button", { name: "Approve" }).click();
		await connected(tab);
		await context.close();
	});

	it("approves nothing for an app this Pi doesn't have", async () => {
		const context = await fresh();
		await (await signIn(context)).close();
		const approval = await ask(await context.newPage(), tagged("01a2d1f1-e84a-7006-ba82-b8b860fb4039"));
		await approval.getByText("names an app that isn't on this Pi").waitFor();
		assert.equal(await approval.getByRole("button", { name: "Approve" }).count(), 0);
		await context.close();
	});
});
