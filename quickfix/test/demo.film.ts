// Films the states of the demo video: the real sheet and the real Pi Roam pages on a sample shop, one picture per state,
// and where things are on them. docs/demo/README.md says how the video is made from these.
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { MySignIns } from "@earendil-works/pi-roam/v1/sign-in";
import { chromium, type Locator, type Page } from "playwright-core";
import { quickfixPlugin } from "../plugin.ts";
import { git, reports, shell, world } from "./world.ts";

const OUT = process.env.DEMO_OUT ?? fileURLToPath(new URL("../../docs/demo/out/", import.meta.url));
/** The part of the page that changes while the text is typed: only that is kept of each letter's picture. */
const TYPED = { x: 868, y: 463, width: 384, height: 108 };
const SITE = "https://shop.example.com";
const TEXT = "SAVE10 is shown but the total is still $480";
const SUMMARY = "The discount was shown but never taken off the total. Now it is, and a test covers it.";
const SHOP = { width: 1276, height: 754 };
const ROAM = { width: 1276, height: 754 };

const CART = `export const items = [
  { name: "Oak desk", note: "140 × 70 cm", price: 400 },
  { name: "Desk lamp", note: "Warm white", price: 80 },
];

export function subtotal(items) {
  return items.reduce((sum, item) => sum + item.price, 0);
}

export function discount(items, code) {
  return code === "SAVE10" ? subtotal(items) / 10 : 0;
}

export function total(items, code) {
  return subtotal(items);
}
`;
const TEST = `import assert from "node:assert/strict";
import { test } from "node:test";
import { items, total } from "../src/cart.js";

test("adds the prices up", () => {
  assert.equal(total(items), 480);
});
`;
const MORE = `
test("takes the discount off the total", () => {
  assert.equal(total(items, "SAVE10"), 432);
});
`;

const html = (tag: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>Fern & Oak</title>
<style>
*{box-sizing:border-box}body{margin:0;font:16px/1.4 Inter,system-ui,sans-serif;color:#1c1b1a;background:#fff}
header{display:flex;align-items:center;gap:54px;padding:0 64px;height:80px;border-bottom:1px solid #e9e6e1}
header b{font-size:22px;letter-spacing:-.01em}header nav{display:flex;gap:36px;font-size:18px;color:#6b6762}
main{padding:26px 64px;width:766px}h1{font-size:34px;letter-spacing:-.02em;margin:0 0 22px}
.item{display:flex;align-items:center;gap:20px;padding:13px 0;border-bottom:1px solid #e9e6e1}.item:first-of-type{padding-top:0}
.pic{width:78px;height:78px;border-radius:8px;background:#f6ece4;border:1px solid #efe3d9;display:grid;place-items:center}
.item div:nth-child(2){flex:1}.item strong{display:block;font-size:19px}.item span{color:#6b6762;font-size:16.5px}
.item em,.row em{font-style:normal;font-size:18.5px}
.row{display:flex;justify-content:space-between;align-items:center;font-size:18.5px;color:#55514c;margin-top:9px}
.row:first-of-type{margin-top:18px}.code{font-size:14px;font-weight:600;color:#7a2a12;background:#fbe9df;border:1px solid #f3d7c8;border-radius:5px;padding:1px 7px;margin-left:6px}
.off{color:#2f7d4f}.total{margin-top:20px;color:#1c1b1a}.total b{font-size:21px}.total strong{font-size:35px;letter-spacing:-.02em}
button.out{margin-top:22px;width:100%;height:58px;border:0;border-radius:8px;background:#7a341c;color:#fff;font:600 19px Inter,sans-serif}
</style>
<header><b>Fern &amp; Oak</b><nav><span>Desks</span><span>Lamps</span><span>Chairs</span></nav></header>
<main><h1>Your cart</h1><div id="items"></div>
<div class="row"><span>Subtotal</span><em id="subtotal"></em></div>
<div class="row"><span>Discount <span class="code">SAVE10</span></span><em class="off" id="discount"></em></div>
<div class="row total"><b>Total</b><strong id="total" data-source="cart.js:14"></strong></div>
<button class="out">Check out</button></main>
<script type="module">
import { items, subtotal, discount, total } from "/src/cart.js";
const money = (n) => (n < 0 ? "−" : "") + "$" + Math.abs(n).toFixed(2);
const pics = [
 '<svg width="56" height="44" viewBox="0 0 56 44"><rect x="2" y="8" width="52" height="5" fill="#a9623a"/><rect x="28" y="13" width="20" height="12" fill="#a9623a"/><circle cx="38" cy="19" r="1.6" fill="#f6ece4"/><path d="M6 13l2 27M50 13l-2 27" stroke="#a9623a" stroke-width="3"/></svg>',
 '<svg width="44" height="50" viewBox="0 0 44 50"><path d="M12 4h20l6 20H6z" fill="#e8705a"/><path d="M22 24v22M11 46h22" stroke="#3d4450" stroke-width="3.4" stroke-linecap="round"/></svg>',
];
document.getElementById("items").innerHTML = items.map((item, i) =>
  '<div class="item"><div class="pic">' + pics[i] + '</div><div><strong>' + item.name + '</strong><span>' + item.note + '</span></div><em>' + money(item.price) + '</em></div>').join("");
document.getElementById("subtotal").textContent = money(subtotal(items));
document.getElementById("discount").textContent = money(-discount(items, "SAVE10"));
document.getElementById("total").textContent = money(total(items, "SAVE10"));
</script>${tag}</html>`;

it("films the demo", { timeout: 600_000 }, async () => {
	await mkdir(OUT, { recursive: true });
	const w = await world(
		[
			shell(
				`sed -i 's/^  return subtotal(items);$/  return subtotal(items) - discount(items, code);/' src/cart.js && cat >> test/cart.test.js <<'END'\n${MORE}END`,
			),
			reports("ready", SUMMARY),
			"Done.",
		],
		{ check: "node --test test/", onIssue: "fix", devices: "ship", shipBy: "base" },
		{ remote: true },
	);
	await mkdir(join(w.folder, "src"));
	await mkdir(join(w.folder, "test"));
	await writeFile(join(w.folder, "src/cart.js"), CART);
	await writeFile(join(w.folder, "test/cart.test.js"), TEST);
	await writeFile(join(w.folder, "package.json"), '{ "type": "module" }\n');
	git(w.folder, "rm", "-q", "price.txt");
	git(w.folder, "add", "-A");
	git(w.folder, "commit", "-q", "-m", "A cart");
	git(w.folder, "push", "-q", "origin", "main");
	const pi = `http://127.0.0.1:${w.t.port}`;

	// The shop: what its main branch holds, with the project's tag.
	let app = w.app as string;
	const tls = await mkdtemp(join(tmpdir(), "demo-tls-"));
	const [key, cert] = [join(tls, "key.pem"), join(tls, "cert.pem")];
	const make = "req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=shop.example.com";
	execFileSync("openssl", [...make.split(" "), "-keyout", key, "-out", cert], { stdio: "ignore" });
	const shop = createServer({ key: await readFile(key), cert: await readFile(cert) }, (request, response) => {
		if (request.url!.startsWith("/src/cart.js")) {
			response.setHeader("content-type", "text/javascript");
			response.setHeader("cache-control", "no-store");
			return void response.end(git(w.remote, "show", "main:src/cart.js"));
		}
		response.setHeader("content-type", "text/html");
		response.end(
			html(
				`<script src="${pi}${quickfixPlugin.route("quickfix.js")}" data-app="${app}" data-release="${git(w.remote, "rev-parse", "main")}" async></script>`,
			),
		);
	});
	await new Promise<void>((resolve) => shop.listen(443, "127.0.0.1", resolve));

	const browser = await chromium.launch({
		executablePath: process.env.CHROMIUM_BIN!,
		args: [
			"--no-proxy-server",
			"--host-resolver-rules=MAP shop.example.com 127.0.0.1",
			"--ip-address-space-overrides=127.0.0.1:443=public",
		],
	});
	const context = await browser.newContext({
		ignoreHTTPSErrors: true,
		viewport: ROAM,
		deviceScaleFactor: 2,
		timezoneId: "America/New_York",
		userAgent:
			"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
	});
	context.setDefaultTimeout(20_000);
	await context.grantPermissions(["local-network-access"], { origin: SITE });

	const shots: Record<string, { file: string; width: number; height: number; at: Record<string, number[]> }> = {};
	const shot = async (
		page: Page,
		name: string,
		at: Record<string, Locator> = {},
		settle = 350,
		clip?: typeof TYPED,
	) => {
		await page.waitForTimeout(settle);
		const size = page.viewportSize()!;
		const found: Record<string, number[]> = {};
		for (const [key, locator] of Object.entries(at)) {
			const box = await locator.first().boundingBox();
			if (box) found[key] = [box.x, box.y, box.width, box.height].map((n) => Math.round(n * 10) / 10);
		}
		await page.screenshot({ path: join(OUT, `${name}.png`), caret: "initial", ...(clip ? { clip } : {}) });
		shots[name] = { file: `${name}.png`, ...size, at: found };
	};
	const button = (page: Page, name: string | RegExp) =>
		page.getByRole("button", { name, exact: typeof name === "string" });

	// Pi Roam, signed in.
	const link = await w.as(w.owner, async (ctx) => (await ctx.get(MySignIns, {})).linkDevice({ origin: pi }, ctx));
	const roam = await context.newPage();
	await roam.goto(link.url);
	await roam.waitForURL((at) => at.pathname !== "/_pi-roam/sign-in/link/");

	// Scene: add the project. It is taken out first, so that the page starts as a new Pi's does.
	await w.whole(w.owner, (held, ctx) => held.remove({ project: app }, ctx));
	await roam.goto(`${pi}${w.page}`);
	const pick = roam.getByRole("combobox").first();
	await pick.waitFor();
	await shot(roam, "add-0", { pick, add: button(roam, "Add") });
	await pick.selectOption({ label: "Shop" }).catch(async () => {
		await pick.click();
		await roam.getByRole("option", { name: "Shop" }).click();
	});
	await shot(roam, "add-1", { pick, add: button(roam, "Add") });
	await button(roam, "Add").click();
	await roam.getByText("Add the tag to your web app").waitFor();
	app = await w.whole(w.owner, async (held) => held.projects.value[0]!.id);
	await w.whole(w.owner, (held, ctx) =>
		held.configure(
			{
				project: app,
				name: "Shop",
				settings: {
					...held.projects.value[0]!.settings,
					check: "node --test test/",
					onIssue: "fix",
					devices: "ship",
					shipBy: "base",
				},
			},
			ctx,
		),
	);
	await shot(roam, "add-2", { copy: roam.getByRole("button", { name: /copy/i }), tag: roam.locator("code").first() });

	// Scene: connect.
	const cart = await context.newPage();
	await cart.addInitScript(() => {
		document.documentElement.spellcheck = false;
	});
	await cart.setViewportSize(SHOP);
	await cart.goto(`${SITE}/cart#quickfix`);
	const connect = button(cart, "Connect");
	await connect.waitFor();
	await shot(cart, "connect-0", { connect, sheet: cart.getByRole("dialog") });
	const opened = cart.waitForEvent("popup");
	await connect.click();
	const approval = await opened;
	await approval.setViewportSize(ROAM);
	const approve = button(approval, "Approve");
	await approve.waitFor();
	await shot(approval, "approve-0", { approve, dialog: approval.getByRole("dialog") }, 900);
	const closed = approval.waitForEvent("close");
	await approve.click();
	await closed;
	await cart.getByText("This browser is connected.").waitFor();
	await shot(cart, "connected-0", { sheet: cart.getByRole("dialog"), close: button(cart, /close/i) });

	// Scene: point at the bug.
	await cart.goto(`${SITE}/cart`);
	const pill = button(cart, "Quick fix");
	await pill.waitFor();
	await cart.waitForLoadState("networkidle");
	const total = cart.locator("#total");
	await shot(cart, "cart-0", { pill, total, out: cart.locator("button.out") });
	await pill.click();
	await cart.mouse.move(1100, 700);
	await shot(cart, "pick-0", { total });
	const box = async (locator: Locator) => (await locator.boundingBox())!;
	const out = await box(cart.locator("button.out"));
	await cart.mouse.move(out.x + out.width / 2, out.y + out.height / 2);
	await shot(cart, "pick-1");
	const sum = await box(total);
	await cart.mouse.move(sum.x + sum.width / 2, sum.y + sum.height / 2);
	await shot(cart, "pick-2");
	await cart.mouse.click(sum.x + sum.width / 2, sum.y + sum.height / 2);
	const field = cart.getByLabel("What is wrong?");
	await field.waitFor();
	const send = button(cart, "Send");
	await field.evaluate((area) => {
		(area as HTMLTextAreaElement).spellcheck = false;
	});
	await cart.mouse.move(5, 5);
	await shot(cart, "say-0", { field, send, sheet: cart.getByRole("dialog") });
	await field.focus();
	for (let n = 1; n <= TEXT.length; n++) {
		await cart.keyboard.type(TEXT[n - 1]!);
		await shot(cart, `say-${n}`, {}, 0, TYPED);
	}
	await send.click();
	await cart
		.getByText("Queued")
		.first()
		.waitFor({ timeout: 5000 })
		.catch(() => {});
	await shot(cart, "sent-0", { sheet: cart.getByRole("dialog") }, 150);

	// Scene: the agent takes it.
	await roam.bringToFront();
	await roam.getByRole("tab", { name: "Captures" }).click();
	await roam.getByText(TEXT).first().waitFor();
	await roam
		.getByText("Working", { exact: true })
		.waitFor({ timeout: 4000 })
		.catch(() => {});
	await shot(roam, "board-0", { card: roam.getByText(TEXT) }, 0);
	const reaches = async (state: string) => {
		for (let n = 0; n < 400; n++) {
			const [row] = await w.whole(w.owner, async (held) => held.captures.value);
			if (row?.state === state) return row;
			await new Promise((resolve) => setTimeout(resolve, 200));
		}
		throw new Error(`never ${state}`);
	};
	const ready = await reaches("ready");
	const ship = button(roam, "Ship it");
	await ship.waitFor();
	await shot(roam, "board-1", { ship, card: roam.getByText(TEXT) });
	const commit = git(w.folder, "rev-parse", "--short", ready.branch);
	const diff = git(w.folder, "show", "--format=", "-U2", ready.branch);
	await ship.click();
	const works = button(roam, "It works");
	await works.waitFor({ timeout: 30_000 });
	await shot(roam, "board-2", { works, card: roam.getByText(TEXT) });

	// Scene: fixed, and asked.
	await cart.bringToFront();
	await button(cart, /close/i).click();
	await shot(cart, "old-0", { total });
	await cart.goto(`${SITE}/cart`);
	const asks = button(cart, "Is it fixed?");
	await asks.waitFor();
	await shot(cart, "fixed-0", { total, asks });
	await asks.click();
	const yes = button(cart, "It works");
	await yes.waitFor();
	await shot(cart, "asks-0", { yes, sheet: cart.getByRole("dialog") });
	await yes.click();
	await cart.getByText("Confirmed").first().waitFor();
	await shot(cart, "asks-1", { sheet: cart.getByRole("dialog") });
	await reaches("confirmed");
	await roam.bringToFront();
	await shot(roam, "board-3", {}, 600);

	const data = { shots, commit, diff, count: TEXT.length, crop: [TYPED.x, TYPED.y, TYPED.width, TYPED.height] };
	await writeFile(join(OUT, "data.js"), `window.DATA=${JSON.stringify(data)}`);
	await browser.close();
	shop.close();
	await rm(tls, { recursive: true });
	await w.close();
});
