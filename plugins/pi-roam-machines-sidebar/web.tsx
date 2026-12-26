// The plugin on the page: two sections of the coding app's sidebar, around its usual tree (order 50), the line
// under each session's row, and the panel showing a session or project of another machine's Pi.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { pageHold } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { modalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { AskedHold } from "./asked.tsx";
import { coversActivity } from "./covers.ts";
import { inOrder, MachineActions } from "./machine-actions.ts";
import { MachinesSection, PlacesSwitch } from "./machines-section.tsx";
import { messages } from "./messages.ts";
import { newSessionsElsewhere } from "./new-elsewhere.tsx";
import { RemoteHolds } from "./remote-host.tsx";
import { RemotePanel } from "./remote-panel.tsx";
import { RemotePlace, remoteRoute } from "./remote-route.ts";
import { sessionRows } from "./session-row.tsx";

export default defineFacet((host, self) => {
	newSessionsElsewhere(host);
	sessionRows(host);
	host.serve(MachineActions, { compose: (table) => inOrder([...table].map(({ value }) => value)) });
	const onShows = coversActivity(host);
	self.contribute(CodingRailSections, [
		{
			slot: "body",
			part: "edgardo.machines.machines",
			order: 40,
			component: (props) => <MachinesSection {...props} onShows={onShows} />,
		},
		{ slot: "body", part: "edgardo.machines.places", order: 49, component: PlacesSwitch },
	]);
	pageHold(self, RemoteHolds);
	pageHold(self, AskedHold);
	modalRouteView(self, { id: RemotePlace, component: RemotePanel, route: remoteRoute });
	self.contribute(Translations, messages.translations);
});
