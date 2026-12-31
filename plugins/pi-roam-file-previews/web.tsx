// The plugin on the page: the row in every message box, its part in how files attach (from where a chat's sent files are
// drawn too), and the person's switch.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { preferenceView } from "@earendil-works/pi-roam/v1/web/preferences";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { Attacher } from "./attacher.tsx";
import { AttachedRow } from "./box.tsx";
import { messages } from "./messages.ts";
import { PreviewsShown, previewsPlugin } from "./plugin.ts";
import { PreviewsRow } from "./preference.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	composerPart(self, { slot: "below", part: previewsPlugin.id("attached"), component: AttachedRow });
	composerPart(self, { slot: "attach", part: previewsPlugin.id("attach"), component: Attacher });
	preferenceView(self, {
		preference: PreviewsShown,
		title: messages.message("shown"),
		group: messages.message("group"),
		description: messages.message("shownHint"),
		component: PreviewsRow,
	});
});
