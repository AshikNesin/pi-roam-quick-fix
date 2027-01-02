// Quick fix on the page: its projects, their captures and the devices; and the approval of a browser.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { BoltIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { homePart } from "@earendil-works/pi-roam/v1/web/home";
import { modalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { AppScreen, SCREEN_READ } from "./app-view.tsx";
import { askedRoute, ConnectRoute } from "./connect.ts";
import { ConnectScreen } from "./connect-view.tsx";
import { AppKind, AppView } from "./contract.ts";
import { QuickfixTile } from "./home-tile.tsx";
import { messages } from "./messages.ts";
import { quickfixPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	thingPage(self, AppKind, {
		title: messages.message("kindTitle"),
		icon: BoltIcon,
		configuration: true,
		views: [{ id: AppView, title: messages.message("view"), area: "main", component: AppScreen, read: SCREEN_READ }],
	});
	homePart(self, { slot: "tile", part: quickfixPlugin.id("tile"), component: QuickfixTile });
	modalRouteView(self, { id: ConnectRoute, component: ConnectScreen, route: askedRoute });
	self.contribute(Translations, messages.translations);
});
