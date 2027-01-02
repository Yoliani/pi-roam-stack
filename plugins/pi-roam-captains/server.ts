// The server serves the captains: their place, their crew thing and their rows.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveRequestTypes, serveSelections } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { serveAccess } from "./access.ts";
import { serveCaptain } from "./captain.ts";
import { serveCrew } from "./crew.ts";
import { serveFollowed } from "./follow.ts";
import { serveHeldReports } from "./held.ts";
import { SessionOffer } from "./offer.ts";
import { serveFaces } from "./pictures.ts";
import { CaptainGroups, CaptainOrder, CrewCardOffered } from "./preferences.ts";
import { AllCaptains } from "./selections.ts";
import { serveSteering } from "./steering.ts";
import { CaptainStore, serveStore } from "./store.ts";
import { serveTags } from "./tagging.ts";

export default defineFacet((host, self) => {
	serveStore(host);
	// Gone for good: an archived one keeps its role for its restore.
	self.contribute(SessionRemoved, async (session, ctx) => {
		await (await ctx.get(CaptainStore, {})).dropStarted({ session }, ctx);
	});
	serveSelections(host, [AllCaptains]);
	serveCaptain(host);
	serveCrew(host);
	serveHeldReports(host);
	serveFollowed(host);
	serveAccess(host);
	serveTags(host);
	serveSteering(host);
	serveFaces(host);
	self.contribute(Preferences, [CrewCardOffered, CaptainOrder, CaptainGroups]);
	serveRequestTypes(self, [SessionOffer]);
});
