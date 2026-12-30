// The maker of the plugin's names: each is `<name>.<short>` (writing-plugins.md, step 1). A module of its own that
// imports nothing of the plugin's, so every file declaring a name imports it without a cycle.

import { plugin } from "@earendil-works/pi-roam/v1";

// The maker of the plugin's names.
export const quickfixPlugin = plugin("io.nesin.quickfix");

/** The public sheet at this version: the repository's `quickfix.js`, served by its git tag. */
export const SHEET_URL = "https://cdn.jsdelivr.net/gh/AshikNesin/pi-roam-quick-fix@0.3.0/quickfix.js";
