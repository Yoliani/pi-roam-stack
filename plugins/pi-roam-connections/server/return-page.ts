import { oauthPageHtml } from "@earendil-works/pi-roam/v1/server";

/** What the browser shows once it is back from a service. Pi's own page tells people to finish in Pi: here Pi does that. */
export const RECEIVED = oauthPageHtml({
	title: "Signing in",
	heading: "Back to Pi",
	message: "Pi has the reply and finishes by itself. You can close this tab.",
});
