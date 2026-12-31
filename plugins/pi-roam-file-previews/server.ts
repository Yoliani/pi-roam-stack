// The server's side: only the person's switch, which Pi keeps.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { PreviewsShown } from "./plugin.ts";

export default defineFacet((_host, self) => {
	self.contribute(Preferences, [PreviewsShown]);
});
