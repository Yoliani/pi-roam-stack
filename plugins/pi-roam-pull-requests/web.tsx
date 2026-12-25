// The plugin on the page: the badge a sidebar places, the tab of a session, and the one reader behind both.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, pageHold } from "@earendil-works/pi-roam/v1/web";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { Badge } from "./badge.tsx";
import { PullBadge, PullPane } from "./contract.web.ts";
import { PullsFeed } from "./feed.tsx";
import { PullGlyph } from "./marks.tsx";
import { messages } from "./messages.ts";
import { Pane } from "./pane.tsx";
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
	self.contribute(Translations, messages.translations);
});
