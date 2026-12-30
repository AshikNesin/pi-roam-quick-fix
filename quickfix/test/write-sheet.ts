// `npm run sheet`: writes the public `quickfix.js`.
import { writeFile } from "node:fs/promises";
import { PUBLIC_FILE, publicSheet } from "./public-sheet.ts";

await writeFile(PUBLIC_FILE, await publicSheet());
