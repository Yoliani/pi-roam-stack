// The lists the sidebar groups by machine: every session and every project below the sidebar's root. Read only.

import { type KindName, marked } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { machinesPlugin } from "./plugin.ts";
import { Snoozed } from "./snooze.ts";

/** Every session below a workspace, the newest activity first. */
export const AllSessions = machinesPlugin.selection("sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** The sessions below a workspace that the person snoozed, those that are back and not opened yet among them. */
export const SnoozedSessions = machinesPlugin.selection("snoozed-sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	where: marked(Snoozed, true),
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/** Every project below a workspace, by name. */
export const AllProjects = machinesPlugin.selection("projects", {
	kinds: [Project],
	depth: "below",
	sort: [{ by: "name", dir: "asc" }],
});

/** The captains below a workspace (the Captains plugin's places, by their kind's name: it need not be installed). */
export const AllCaptains = machinesPlugin.selection("captains", {
	kinds: [{ name: "edgardo.captains.captain" as KindName }],
	depth: "below",
	sort: [],
});

/** The Captains plugin's own section of the sidebar. */
export const CAPTAINS_SECTION = "edgardo.captains.captains";
