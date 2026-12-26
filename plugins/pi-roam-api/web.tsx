// The plugin on the page: the owners' API page, its row in This Pi, and how a message sent with a key is drawn.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { appView, LanIcon, PiSettings } from "@earendil-works/pi-roam/v1/web";
import { entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import { ApiApp, ApiPage, ApiSettingRow } from "./api-page.tsx";
import { messages } from "./messages.ts";
import { Sent } from "./own.ts";
import { apiPlugin } from "./plugin.ts";
import { SentBody } from "./sent-row.tsx";

export default defineFacet((_host, self) => {
	appView(self, {
		id: ApiApp,
		title: messages.message("title"),
		icon: LanIcon,
		component: ApiPage,
		listed: false,
	});
	// After Plugins (10) and Policy (11).
	self.contribute(PiSettings, [{ slot: "this-pi", part: apiPlugin.id("row"), order: 20, component: ApiSettingRow }]);
	entryRenderer(self, Sent, SentBody);
	self.contribute(Translations, messages.translations);
});
