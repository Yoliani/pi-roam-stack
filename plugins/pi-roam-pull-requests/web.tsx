// The plugin on the page: the badge a sidebar places, the line under the message box, the tab, and the one reader behind them.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, pageHold } from "@earendil-works/pi-roam/v1/web";
import { composerPart, SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { Badge } from "./badge.tsx";
import { Chip } from "./chip.tsx";
import { PullBadge, PullPane } from "./contract.web.ts";
import { PullsFeed } from "./feed.tsx";
import { ComposerReach } from "./hand.tsx";
import { PullGlyph } from "./marks.tsx";
import { messages } from "./messages.ts";
import { Pane } from "./pane.tsx";
import { pullsPlugin } from "./plugin.ts";
import { pullRoute } from "./route.ts";

export default defineFacet((_host, self) => {
	pageHold(self, PullsFeed);
	self.contribute(Components, [componentOf(PullBadge, Badge)]);
	self.contribute(SessionParts, [
		sidePart({
			token: PullPane,
			title: messages.message("title"),
			icon: PullGlyph,
			component: Pane,
			route: pullRoute,
			tabTitle: (ref) => (ref === undefined ? undefined : `#${ref.number}`),
		}),
	]);
	composerPart(self, { slot: "footer", part: pullsPlugin.id("chip"), component: Chip });
	composerPart(self, { slot: "below", part: pullsPlugin.id("reach"), component: ComposerReach });
	self.contribute(Translations, messages.translations);
});
