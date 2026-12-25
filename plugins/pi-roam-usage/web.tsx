// The plugin on the page: its button in the title bar, on every page.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { pageHold } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import { UsageItem } from "./usage-button.tsx";

export default defineFacet((_host, self) => {
	pageHold(self, UsageItem);
	self.contribute(Translations, messages.translations);
});
