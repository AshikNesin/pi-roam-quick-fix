// What the page's test does in the test process: finds the Pi's one Quick fix, and sends as `curl` does, with no site.
import { BACKGROUND_CONTEXT, type IdOf, until } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { caseServer, within } from "@earendil-works/pi-roam/v1/testing";
import { AppKind } from "../contract.ts";
import { quickfixPlugin } from "../plugin.ts";

/** Quick fix's thing: seeded in Pi when the plugin registered. */
export async function quickfix(): Promise<IdOf<typeof AppKind>> {
	return caseServer().host.root(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: AppKind.name });
		return (await until(one.thing, (id) => id !== "", within("Quick fix", ctx))) as IdOf<typeof AppKind>;
	}, BACKGROUND_CONTEXT);
}

export async function trade(link: string): Promise<{ status: number; body: unknown }> {
	const answer = await fetch(`http://127.0.0.1:${caseServer().port}${quickfixPlugin.route("api/v1/connect")}`, {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ link }),
	});
	return { status: answer.status, body: await answer.json() };
}
