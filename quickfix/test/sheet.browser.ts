// The sheet in a real browser, on an app of another origin with a strict content security policy.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, it } from "node:test";
import { type Browser, chromium, type Page } from "playwright-core";
import { quickfixPlugin } from "../plugin.ts";
import { git, reports, shell, type World, world } from "./world.ts";

const COMMA = "Prices of a thousand and more have a comma now.";
let w: World;
let browser: Browser;
let page: Page;
let url: string;
let pi: string;
let release = "0000000";
let script: Buffer;

const shop = createServer((request, response) => {
	if (request.url === "/quickfix.js") {
		response.setHeader("content-type", "text/javascript");
		return void response.end(script);
	}
	if (request.url!.startsWith("/broken")) return void response.writeHead(500).end();
	response.setHeader("content-type", "text/html");
	response.setHeader(
		"content-security-policy",
		`default-src 'self'; script-src 'self' 'nonce-a'; connect-src 'self' ${pi}; img-src 'self' blob:`,
	);
	response.end(`<!doctype html><title>Shop</title><h1>Your cart</h1><p data-testid="total">$1242</p>
<input aria-label="Card number" value="4111 1111"><button>Pay</button>
<script nonce="a">setTimeout(() => { throw new Error("rate is undefined") }, 50); fetch("/broken?secret=1")</script>
<script src="/quickfix.js" data-pi="${pi}" data-release="${release}" async></script>`);
});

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
	script = Buffer.from(await (await fetch(`${pi}${quickfixPlugin.route("quickfix.js")}`)).arrayBuffer());
	await new Promise<void>((resolve) => shop.listen(0, "127.0.0.1", resolve));
	url = `http://localhost:${(shop.address() as AddressInfo).port}/cart?user=7`;
	const executablePath = process.env.CHROMIUM_BIN;
	browser = await chromium.launch(executablePath === undefined ? { channel: "chrome" } : { executablePath });
	page = await browser.newPage();
	page.setDefaultTimeout(10_000);
});
after(async () => {
	await browser?.close();
	shop.close();
	await w?.close();
});

it("goes from a picked element to a shipped change the app runs", async () => {
	const button = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" });
	await page.goto(url);
	await page.waitForLoadState("networkidle");
	assert.equal(await page.locator("quick-fix").count(), 0, "a visitor sees nothing");

	await page.goto(`${url}#quickfix`);
	const { code } = await w.holding((held, ctx) => held.pair({ name: "Chrome" }, ctx));
	await page.getByLabel("Pairing code").fill(code);
	await button("Pair").click();
	await button("Cancel").click();
	assert.equal(new URL(page.url()).hash, "");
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
