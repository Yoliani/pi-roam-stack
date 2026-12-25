// The plugin on the page: the captain kind's form and screen, its section and rows in the coding app's sidebar, and
// "New captain" beside New session and New project.

import { defineFacet, Pi, Translations } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { Recommended, SmartToyIcon, thingPage, workspacePage } from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows, CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { CaptainMake } from "./captain-make.tsx";
import { CaptainScreen } from "./captain-screen.tsx";
import { captainComposer } from "./composer.tsx";
import { Captain, CaptainView, CrewKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { captainsPlugin } from "./plugin.ts";
import { CAPTAIN_ROWS, CaptainsSection } from "./rail.tsx";

export default defineFacet((host, self) => {
	captainComposer(host);
	workspacePage(self, Captain, {
		title: messages.message("captain"),
		icon: SmartToyIcon,
		make: { component: CaptainMake },
		views: [{ id: CaptainView, title: messages.message("captain"), component: CaptainScreen }],
	});
	thingPage(self, CrewKind, { title: messages.message("crew"), icon: SmartToyIcon, views: [] });
	self.contribute(CodingRailSections, [
		// Between Pinned (10) and the places (50; the Machines sidebar's 40).
		{ slot: "body", part: captainsPlugin.id("captains"), order: 30, component: CaptainsSection },
	]);
	self.contribute(CodingRailRows, [CAPTAIN_ROWS]);
	self.contribute(Recommended, [
		{ place: Pi, app: CodingApp, kinds: [Captain] },
		{ place: Project, kinds: [Captain] },
	]);
	self.contribute(Translations, messages.translations);
});
