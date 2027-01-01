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
	await page.user.type(await page.screen.findByRole("textbox", { name: "Web app address" }), "shop.example.com");
	// The tag names this app.
	assert.match(page.screen.getByText(/^<script /).textContent!, / data-app="[\w-]{36}" async><\/script>$/);
	await page.user.type(page.screen.getByRole("textbox", { name: "Device name" }), "Phone");
	await page.user.click(page.screen.getByRole("button", { name: "Pair a device" }));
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
	await page.user.click(page.screen.getByRole("button", { name: "Dismiss" }));
	await page.screen.findByRole("button", { name: /dismissed/i });
});
