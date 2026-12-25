// The server serves the captains: their place, their crew thing and their rows.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveSelections } from "@earendil-works/pi-roam/v1/server";
import { serveCaptain } from "./captain.ts";
import { serveCrew } from "./crew.ts";
import { AllCaptains } from "./selections.ts";
import { serveStore } from "./store.ts";

export default defineFacet((host) => {
	serveStore(host);
	serveSelections(host, [AllCaptains]);
	serveCaptain(host);
	serveCrew(host);
});
