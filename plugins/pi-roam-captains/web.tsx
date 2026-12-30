// The plugin on the page: the captain kind's form, screen and settings window, its section and rows in the coding app's sidebar, and
// "New captain" beside New session and New project.

import { defineFacet, Pi, Translations } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { Recommended, requestForm, SmartToyIcon, thingPage, workspacePage } from "@earendil-works/pi-roam/v1/web";
import { CodingRailRows, CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { modalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { preferenceView } from "@earendil-works/pi-roam/v1/web/preferences";
import { entryRenderer, SessionParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { BoardLine } from "./board-card.tsx";
import { CaptainMake } from "./captain-make.tsx";
import { CaptainScreen } from "./captain-screen.tsx";
import { CaptainSettings, CaptainSettingsRoute, captainRoute } from "./captain-settings.tsx";
import { captainComposer } from "./composer.tsx";
import { Captain, CaptainView, CrewKind } from "./contract.ts";
import { CrewCardRow, crewCardPart } from "./crew-card.tsx";
import { messages } from "./messages.ts";
import { SessionOffer } from "./offer.ts";
import { OfferDescription, OfferForm } from "./offer-form.tsx";
import { captainsPlugin } from "./plugin.ts";
import { CrewCardOffered } from "./preferences.ts";
import { CAPTAIN_ROWS, CaptainsSection } from "./rail.tsx";
import { LearnedLine, QuietLine, TakenBackLine, tagsOnPage } from "./tag-view.tsx";
import { BoardNews, LearnedRule, QuietTurn, RuleTakenBack } from "./turns.ts";

export default defineFacet((host, self) => {
	captainComposer(host);
	workspacePage(self, Captain, {
		title: messages.message("captain"),
		icon: SmartToyIcon,
		make: { component: CaptainMake },
		views: [{ id: CaptainView, title: messages.message("captain"), component: CaptainScreen }],
	});
	thingPage(self, CrewKind, { title: messages.message("crew"), icon: SmartToyIcon, views: [] });
	modalRouteView(self, { id: CaptainSettingsRoute, component: CaptainSettings, route: captainRoute });
	// Kept while it is read again, as a session made is: what was picked, and made, stays known.
	requestForm(self, SessionOffer, OfferForm, { description: OfferDescription, keepDraft: true });
	self.contribute(SessionParts, [crewCardPart]);
	tagsOnPage(self);
	entryRenderer(self, QuietTurn, QuietLine);
	entryRenderer(self, BoardNews, ({ entry }) => <BoardLine {...entry.data} />);
	entryRenderer(self, LearnedRule, ({ entry }) => <LearnedLine {...entry.data} />);
	entryRenderer(self, RuleTakenBack, ({ entry }) => <TakenBackLine {...entry.data} />);
	preferenceView(self, {
		preference: CrewCardOffered,
		group: messages.message("captains"),
		title: messages.message("crewCard"),
		description: messages.message("crewCardHint"),
		component: CrewCardRow,
	});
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
