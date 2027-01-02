// Quick fix's page, with a project's settings, in a real browser, on a real server.
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { HomeTile } from "@earendil-works/pi-roam/v1/web/home";
import { waitFor } from "@testing-library/dom";
import { AppView } from "../contract.ts";
import { QuickfixTile } from "../home-tile.tsx";
import { quickfixPlugin } from "../plugin.ts";
import { quickfix, trade } from "./page.node.ts";

it("adds a project, pairs a device and shows what it sends", async () => {
	const page = await componentPage({ as: "owner" });
	page.show(await quickfix(), AppView);
	// Nothing to make first: Quick fix is there, and offers the places sessions are made in. Here that is Team alone.
	await page.screen.findByText(/^Add a project, and send bugs/);
	await page.user.click(await page.screen.findByRole("button", { name: "Add" }));
	// A new project says what to do, in order; the line for the website names it.
	await page.screen.findByRole("region", { name: "Set up Team" });
	assert.deepEqual(
		page.screen.getAllByRole("listitem").map((step) => step.querySelector("strong")!.textContent),
		["Add the tag to your web app", "Connect your browser", "Send your first bug"],
	);
	assert.match(page.screen.getByText(/^<script /).textContent!, / data-app="[\w-]{36}" async><\/script>$/);
	// Every place of Coding is here now.
	assert.equal(page.screen.queryByRole("button", { name: "Add" }), null);
	// Team starts its sessions in no folder, so its project asks for one, in its own settings.
	page.screen.getByText("Set the repository folder in its Settings before the first fix.");
	await page.user.click(page.screen.getByRole("button", { name: "Settings of Team" }));
	await page.user.type(page.screen.getByRole("textbox", { name: /^Repository folder/ }), "~/code/shop");
	const name = page.screen.getByRole("textbox", { name: "Name" });
	await page.user.clear(name);
	await page.user.type(name, "Shop web");
	await page.user.click(page.screen.getByRole("button", { name: "Save" }));
	await page.screen.findByText("~/code/shop");
	await page.user.click(await page.screen.findByRole("button", { name: "Tag of Shop web" }));
	await page.screen.findByRole("region", { name: "Set up Shop web" });
	// Another device: out of the way until it is asked for.
	await page.user.click(page.screen.getByRole("button", { name: "Pair a device" }));
	await page.user.type(page.screen.getByRole("textbox", { name: "Web app address" }), "shop.example.com");
	await page.user.type(page.screen.getByRole("textbox", { name: "Device name" }), "Phone");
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
	// Set up: the steps make way, and nobody is taken out of the page they are on.
	await waitFor(() => assert.equal(page.screen.queryByRole("region", { name: "Set up Shop web" }), null));
	// The board: an improvement is planned first, so it is with what is in progress, or already needs you.
	await page.user.click(page.screen.getByRole("tab", { name: "Captures" }));
	await page.screen.findByText("Dark mode please");
	assert.deepEqual(
		page.screen.getAllByRole("region").map((column) => column.getAttribute("aria-label")),
		["Needs you", "In progress", "Shipped: check it", "Saved for later"],
	);
	// The settings are not on the board.
	assert.equal(page.screen.queryByRole("button", { name: "Settings of Shop web" }), null);
	// What a capture seldom needs is behind More.
	assert.equal(page.screen.queryByRole("button", { name: "Dismiss" }), null);
	await page.user.click(page.screen.getByRole("button", { name: "More about: Dark mode please" }));
	await page.user.click(page.screen.getByRole("button", { name: "Dismiss" }));
	await page.screen.findByRole("button", { name: /dismissed/i });
});

it("tells Home its tile, which opens Quick fix", async () => {
	const page = await componentPage({ as: "owner" });
	const thing = await quickfix();
	const told: (HomeTile | null)[] = [];
	page.render(
		<div data-tile-part="">
			<QuickfixTile onTile={(tile) => told.push(tile)} />
		</div>,
	);
	await waitFor(() => assert.equal(told.at(-1)?.title, "Quick fix"));
	assert.ok(told.at(-1)!.path.includes(thing), told.at(-1)!.path);
	assert.equal(document.querySelector("[data-tile-part]")?.childElementCount, 0);
});
