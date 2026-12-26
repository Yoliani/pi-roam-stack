// The plugin on the page: the window before archiving, the page with the rule and the history, the sidebar's row and
// menu items, an agent's proposal, and the agents' tools in Settings.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { ArchiveIcon, CheckRow, plugin, requestForm, thingPage } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { modalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { ArchiveRoute, ArchiveSheet, archiveRoute } from "./archive-sheet.tsx";
import { SWITCHES, TidyPage, TidyTools } from "./contract.ts";
import { messages } from "./messages.ts";
import { TidyScreen } from "./page.tsx";
import { tidyPlugin } from "./plugin.ts";
import { Proposal } from "./proposal.ts";
import { ProposalForm } from "./proposal-form.tsx";
import { DONE_SECTION, menuItems } from "./rail.tsx";

const PageView = plugin(tidyPlugin.name).view("page");

export default defineFacet((host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, TidyPage, {
		title: messages.message("title"),
		icon: ArchiveIcon,
		// Its way in is the sidebar's: it is no content of a place.
		configuration: true,
		views: [{ id: PageView, title: messages.message("title"), area: "main", component: TidyScreen }],
	});
	modalRouteView(self, { id: ArchiveRoute, component: ArchiveSheet, route: archiveRoute });
	self.contribute(CodingRailSections, [DONE_SECTION]);
	menuItems(host);
	requestForm(self, Proposal, ProposalForm, { icon: ArchiveIcon });
	switchesPage(self, TidyTools, {
		makeRow: CheckRow,
		title: messages.message("toolsTitle"),
		icon: ArchiveIcon,
		switches: SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			list: { label: messages.message("tool", "list") },
			propose: { label: messages.message("tool", "propose") },
		},
	});
});
