// The plugin on the page: two sections of the coding app's sidebar, around its usual tree (order 50), the line
// under each session's row, and the panel showing a session or project of another machine's Pi.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { pageHold } from "@earendil-works/pi-roam/v1/web";
import { CodingRailActions, CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { modalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { preferenceView } from "@earendil-works/pi-roam/v1/web/preferences";
import { AskedHold } from "./asked.tsx";
import { coversActivity, hasArchived } from "./covers.ts";
import { inOrder, MachineActions } from "./machine-actions.ts";
import { MachinesSection, PlacesSwitch } from "./machines-section.tsx";
import { MachinesRoute, MachinesSheet } from "./machines-sheet.tsx";
import { messages } from "./messages.ts";
import { newSessionsElsewhere } from "./new-elsewhere.tsx";
import { Switch } from "./preference-switch.tsx";
import { AllPlaces, ByMachine } from "./preferences.ts";
import { PROJECT_PLACES, ProjectPlaces, ProjectSheet, projectRoute } from "./project-sheet.tsx";
import { RemoteHolds } from "./remote-host.tsx";
import { RemotePanel } from "./remote-panel.tsx";
import { RemotePlace, remoteRoute } from "./remote-route.ts";
import { SectionActions } from "./section-actions.ts";
import { sessionRows } from "./session-row.tsx";

export default defineFacet((host, self) => {
	newSessionsElsewhere(host);
	sessionRows(host);
	host.serve(MachineActions, { compose: (table) => inOrder([...table].map(({ value }) => value)) });
	const onShows = coversActivity(host);
	const onSections = hasArchived(host);
	host.serve(SectionActions, {
		compose: (table) => [...table].flatMap(({ value }) => value).sort((a, b) => a.order - b.order),
	});
	self.contribute(CodingRailSections, [
		{
			slot: "body",
			part: "edgardo.machines.machines",
			order: 40,
			component: (props) => <MachinesSection {...props} onSections={onSections} onShows={onShows} />,
		},
		{ slot: "body", part: "edgardo.machines.places", order: 49, component: PlacesSwitch },
	]);
	preferenceView(self, {
		preference: ByMachine,
		title: messages.message("byMachine"),
		description: messages.message("byMachineHint"),
		group: messages.message("preferences"),
		component: (named) => <Switch {...named} preference={ByMachine} />,
	});
	preferenceView(self, {
		preference: AllPlaces,
		title: messages.message("allPlaces"),
		description: messages.message("allPlacesHint"),
		group: messages.message("preferences"),
		component: (named) => <Switch {...named} preference={AllPlaces} />,
	});
	self.contribute(CodingRailActions, [PROJECT_PLACES]);
	modalRouteView(self, { id: MachinesRoute, component: MachinesSheet });
	modalRouteView(self, { id: ProjectPlaces, component: ProjectSheet, route: projectRoute });
	pageHold(self, RemoteHolds);
	pageHold(self, AskedHold);
	modalRouteView(self, { id: RemotePlace, component: RemotePanel, route: remoteRoute });
	self.contribute(Translations, messages.translations);
});
