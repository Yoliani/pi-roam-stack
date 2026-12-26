// The sessions an automation can wake, for its form to choose from.

import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { automationsPlugin } from "./plugin.ts";

/** Every session below a place, the last used first. */
export const AllSessions = automationsPlugin.selection("sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	sort: [{ by: "touchedAt", dir: "desc" }],
});
