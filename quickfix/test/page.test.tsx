// The app's page and settings in a real browser, on a real server.
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { AppView } from "../contract.ts";
import { quickfixPlugin } from "../plugin.ts";
import { addApp } from "./page.node.ts";

it("pairs a device and shows what it sends", async () => {
	const page = await componentPage({ as: "owner" });
	page.show(await addApp(page.team, page.person), AppView);
	await page.user.type(await page.screen.findByRole("textbox", { name: "Device name" }), "Phone");
	await page.user.click(page.screen.getByRole("button", { name: "Pair a device" }));
	const code = (await page.screen.findByText(/^\w{5}-\w{5}$/)).textContent;
	const paired = await fetch(quickfixPlugin.route("api/v1/pair"), {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ code }),
	});
	assert.equal(paired.status, 201);
	const { data } = (await paired.json()) as { data: { token: string } };
	await page.screen.findByText("Phone");
	assert.equal(page.screen.queryByText(String(code)), null);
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
