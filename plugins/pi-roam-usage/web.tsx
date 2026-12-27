// The plugin on the page: the ring in the sidebar's foot, and on pages without one the button in the title bar.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { pageHold } from "@earendil-works/pi-roam/v1/web";
import { ringInFoot } from "./foot.tsx";
import { messages } from "./messages.ts";
import { UsageInFoot, UsageItem } from "./usage-button.tsx";

export default defineFacet((host, self) => {
	ringInFoot(host, UsageInFoot);
	pageHold(self, UsageItem);
	self.contribute(Translations, messages.translations);
});
