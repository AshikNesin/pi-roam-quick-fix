// The app kind on the page: its captures and devices, and its settings.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { BoltIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { AppSettings, SETTINGS_READ } from "./app-settings.tsx";
import { AppScreen, SCREEN_READ } from "./app-view.tsx";
import { AppKind, AppView } from "./contract.ts";
import { messages } from "./messages.ts";

export default defineFacet((_host, self) => {
	thingPage(self, AppKind, {
		title: messages.message("kindTitle"),
		icon: BoltIcon,
		configuration: true,
		views: [{ id: AppView, title: messages.message("view"), area: "main", component: AppScreen, read: SCREEN_READ }],
		settings: { component: AppSettings, read: SETTINGS_READ },
	});
	self.contribute(Translations, messages.translations);
});
