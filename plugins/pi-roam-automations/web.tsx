// The plugin on the page: the automations' page and the sidebar's part of it, an agent's proposal, a run's task in the
// transcript, and the agents' tools in Settings.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CalendarMonthIcon, CheckRow, plugin, requestForm, thingPage } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import styles from "./automations.module.css";
import { AutomationsPage, AutomationTools, SWITCHES } from "./contract.ts";
import { messages } from "./messages.ts";
import { RunEntry } from "./own.ts";
import { AutomationsScreen, pageRoute } from "./page.tsx";
import { automationsPlugin } from "./plugin.ts";
import { Proposal } from "./proposal.ts";
import { ProposalForm } from "./proposal-form.tsx";
import { AUTOMATIONS_SECTION } from "./rail.tsx";

export const PageView = plugin(automationsPlugin.name).view("page");

const labelOf = (tool: (typeof SWITCHES)[number]) => ({ label: messages.message("tool", tool) });

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, AutomationsPage, {
		title: messages.message("pageKind"),
		icon: CalendarMonthIcon,
		// Its way in is the sidebar's: it is no content of a place.
		configuration: true,
		views: [
			{
				id: PageView,
				title: messages.message("pageKind"),
				area: "main",
				component: AutomationsScreen,
				route: pageRoute,
			},
		],
	});
	self.contribute(CodingRailSections, [AUTOMATIONS_SECTION]);
	requestForm(self, Proposal, ProposalForm, { icon: CalendarMonthIcon, keepDraft: true });
	entryRenderer(self, RunEntry, ({ entry }) => <p className={styles.runTask}>{entry.data.task}</p>);
	switchesPage(self, AutomationTools, {
		makeRow: CheckRow,
		title: messages.message("toolsTitle"),
		icon: CalendarMonthIcon,
		switches: SWITCHES,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		labels: {
			schedule: labelOf("schedule"),
			propose: labelOf("propose"),
			list: labelOf("list"),
			change: labelOf("change"),
			pause: labelOf("pause"),
			resume: labelOf("resume"),
			remove: labelOf("remove"),
		},
	});
});
