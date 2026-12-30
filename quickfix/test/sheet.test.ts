import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { it } from "node:test";
import { SHEET_URL } from "../plugin.ts";
import { PUBLIC_FILE, publicSheet } from "./public-sheet.ts";

it("keeps the public quickfix.js, its address and the docs at this version", async () => {
	const read = (path: string) => readFile(new URL(`../../${path}`, import.meta.url), "utf8");
	assert.equal(await readFile(PUBLIC_FILE, "utf8"), await publicSheet(), "run `npm run sheet`");
	const { version } = JSON.parse(await read("package.json")) as { version: string };
	assert.match(SHEET_URL, new RegExp(`@${version.replaceAll(".", "\\.")}/quickfix\\.js$`));
	for (const doc of ["README.md", "quickfix/README.md"]) assert.ok((await read(doc)).includes(SHEET_URL), doc);
});
