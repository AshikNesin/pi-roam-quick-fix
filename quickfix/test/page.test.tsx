// The app's page and settings in a real browser, on a real server.
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { AppView } from "../contract.ts";
import { quickfixPlugin } from "../plugin.ts";
import { addApp, trade } from "./page.node.ts";

it("pairs a device and shows what it sends", async () => {
	const page = await componentPage({ as: "owner" });
	page.show(await addApp(page.team, page.person), AppView);
	// A new app says what to do, in order; the line for the website names this app.
	await page.screen.findByText("Set up this app");
	assert.deepEqual(
		page.screen.getAllByRole("listitem").map((step) => step.querySelector("strong")!.textContent),
		[
			"Tell your Pi where the code is",
			"Add Quick fix to your website",
			"Connect your browser",
			"Report your first bug",
		],
	);
	assert.match(page.screen.getByText(/^<script /).textContent!, / data-app="[\w-]{36}" async><\/script>$/);
	await page.user.type(page.screen.getByRole("textbox", { name: "Code folder" }), "~/code/shop");
	await page.user.click(page.screen.getByRole("button", { name: "Save" }));
	await page.screen.findByText("~/code/shop");
	assert.deepEqual(
		page.screen.getAllByRole("listitem").map((step) => step.dataset.done),
		["true", "false", "false", "false"],
	);
	// Another device: out of the way until it is asked for.
	await page.user.click(page.screen.getByRole("button", { name: "Connect a phone or another browser" }));
	await page.user.type(page.screen.getByRole("textbox", { name: "Website address" }), "shop.example.com");
	await page.user.type(page.screen.getByRole("textbox", { name: "Name" }), "Phone");
	await page.user.click(page.screen.getByRole("button", { name: "Make a one-time link" }));
	const { value: link } = await page.screen.findByRole<HTMLInputElement>("textbox", { name: "One-time link" });
	assert.match(link, /^https:\/\/shop\.example\.com\/#quickfix=/);
	// The Pi is at a loopback address here, which no phone reaches.
	page.screen.getByText(/^Open it in another browser on this computer\..*Tunnel host name/);
	assert.equal(page.screen.queryByRole("img", { name: "The link as a QR code" }), null);
	// As the command beside it does, which no site stands behind.
	const command = page.screen.getByText(/^curl /).textContent!;
	assert.ok(command.includes(JSON.stringify({ link })) && command.endsWith(quickfixPlugin.route("api/v1/connect")));
	const paired = await trade(link);
	assert.equal(paired.status, 201);
	const { data } = paired.body as { data: { token: string } };
	await page.screen.findByText("Phone");
	assert.equal(page.screen.queryByText(/^curl /), null);
	const body = new FormData();
	body.set("text", "Dark mode please");
	body.set("kind", "feature_request");
	const sent = await fetch(quickfixPlugin.route("api/v1/feedback"), {
		method: "POST",
		headers: { authorization: `Bearer ${data.token}` },
		body,
	});
	assert.equal(sent.status, 201);
	await page.screen.findByText("Dark mode please");
	// Set up: the steps make way for the reports.
	assert.equal(page.screen.queryByText("Set up this app"), null);
	await page.user.click(page.screen.getByRole("button", { name: "Dismiss" }));
	await page.screen.findByRole("button", { name: /dismissed/i });
});
