// The server's side: the person's switch, which Pi keeps, and one rule of the page. Pi lets a page play a video from Pi's
// own address alone; one just attached is still in the browser, at a `blob:` address of the page's own.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Http } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { PreviewsShown, previewsPlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
	self.contribute(Preferences, [PreviewsShown]);
	contribute(host, previewsPlugin.id("page-media"), (part) =>
		part.contribute(Http, { csp: { "media-src": ["blob:"] } }),
	);
});
