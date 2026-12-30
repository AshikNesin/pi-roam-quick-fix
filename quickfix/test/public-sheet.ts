// The public `quickfix.js`: what the plugin gives to download, with a line on where it comes from.
import { readFile } from "node:fs/promises";
import { WIDGET } from "../widget.ts";

export const PUBLIC_FILE = new URL("../../quickfix.js", import.meta.url);

export async function publicSheet(): Promise<string> {
	const { version } = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8")) as {
		version: string;
	};
	// Without the gaps its types leave.
	const tidy = WIDGET.replace(/[ \t]+$/gm, "").replace(/\n{2,}/g, "\n");
	return `/*! Quick fix ${version} | MIT | github.com/AshikNesin/pi-roam-quick-fix | written by \`npm run sheet\` */\n${tidy}`;
}
