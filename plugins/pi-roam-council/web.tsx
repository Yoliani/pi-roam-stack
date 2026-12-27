// The plugin on the page: a council's page and form, and the sidebar's part.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { ForumIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { CouncilKind, CouncilView } from "./contract.ts";
import { messages } from "./messages.ts";
import { COUNCILS_SECTION } from "./rail.tsx";
import { CouncilScreen, councilRoute, READ } from "./screen.tsx";
import { CouncilMake, CouncilSettings, SETTINGS_READ } from "./setup-form.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, CouncilKind, {
		title: messages.message("kind"),
		icon: ForumIcon,
		views: [
			{
				id: CouncilView,
				title: messages.message("view"),
				area: "main",
				component: CouncilScreen,
				route: councilRoute,
				read: READ,
			},
		],
		make: { component: CouncilMake },
		settings: { component: CouncilSettings, read: SETTINGS_READ },
	});
	self.contribute(CodingRailSections, [COUNCILS_SECTION]);
});
