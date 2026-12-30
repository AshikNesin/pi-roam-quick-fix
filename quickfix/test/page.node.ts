// What the page's test does in the test process: adds an app as a person, which `page.make` (the server) may not.
import { BACKGROUND_CONTEXT, type PersonId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import { AppKind } from "../contract.ts";
import type { AppId } from "../store.ts";

export async function addApp(workspace: WorkspaceId, person: PersonId): Promise<AppId> {
	return caseServer().host.root(async (ctx) => {
		const by = { kind: "person", person } as const;
		const input = { workspace, name: "Shop web", input: {} as never, by };
		return (await makeThing(await ctx.get(Things, {}), AppKind, input, ctx)).thing as AppId;
	}, BACKGROUND_CONTEXT);
}
