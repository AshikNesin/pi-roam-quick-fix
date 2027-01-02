// Quick fix on Home: a tile that opens the Pi's one Quick fix. It draws nothing itself.
import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { useLinks, useMessages, useThings, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import type { HomeTileProps, PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { useLayoutEffect } from "react";
import { AppKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** A bolt on the brand's pixel grid: each cell its row, column and color. */
const BOLT: PixelGlyph = {
	columns: 4,
	cells: [
		[0, 2, "yellow"],
		[1, 1, "yellow"],
		[2, 0, "yellow"],
		[2, 1, "yellow"],
		[2, 2, "coral"],
		[2, 3, "coral"],
		[3, 2, "coral"],
		[4, 1, "coral"],
	],
};

const INFO = ["info"] as const;

/**
 * Tells Home the tile once Quick fix is known: the one seeded in Pi, for whoever is let in on it there. Nobody else
 * gets a tile.
 */
export function QuickfixTile({ onTile }: HomeTileProps) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const listed = useThings(PI_WORKSPACE, { kind: AppKind, from: "here" });
	const title = t("kindTitle");
	const workspace = pi.kind === "ready" && pi.held.data.info.present ? pi.held.data.info.workspace : undefined;
	const thing = listed.kind === "ready" ? (listed.rows.find((row) => row.fixed) ?? listed.rows[0])?.thing : undefined;
	const path =
		workspace === undefined || thing === undefined ? undefined : links.href({ kind: "thing", workspace, thing });
	useLayoutEffect(() => {
		onTile(path === undefined ? null : { title, glyph: BOLT, path });
	}, [onTile, path, title]);
	return null;
}
