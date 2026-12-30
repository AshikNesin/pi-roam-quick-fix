import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { it } from "node:test";
import { PUBLIC_FILE, publicSheet } from "./public-sheet.ts";

it("keeps the public quickfix.js as the plugin's own", async () => {
	assert.equal(await readFile(PUBLIC_FILE, "utf8"), await publicSheet(), "run `npm run sheet`");
});
