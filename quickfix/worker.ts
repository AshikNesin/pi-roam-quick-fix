// The plugin on a session's worker: the agent's one tool. It takes no capture's id: the server knows which capture a
// session works on, so an agent reports on its own only.
import { contribute, defineFacet, obj, str } from "@earendil-works/pi-roam/v1";
import { chord, defineExtension } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { Outcome, REPORT_TOOL, Reports } from "./contract.ts";
import { quickfixPlugin } from "./plugin.ts";

export default defineFacet((host) => {
	contribute(host, quickfixPlugin.id("tools"), (self) => {
		const report = defineTool({
			name: REPORT_TOOL,
			description:
				"Reports on the capture this session was started for, once, as your last step. `outcome`: `ready` (the change is made), `question` (you need an answer) or `cannot`. `summary`: one or two sentences for the person who sent it. Refused in any other session.",
			parameters: obj({ outcome: Outcome, summary: str({ min: 1, max: 4_000 }) }),
			structuredOutputSchema: obj({ taken: str() }),
			execute: async (args, _api, context) =>
				answered(await chord(async (ctx) => (await ctx.get(Reports, {})).report(args, ctx), context)),
		});
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: quickfixPlugin.id("extension"),
				namespace: {
					name: "io__nesin__quickfix",
					description: "Report on the bug or improvement this session was started for (Quick fix sessions only).",
				},
				tools: [report],
			}),
		]);
	});
});
