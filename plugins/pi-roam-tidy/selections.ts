// The lists the plugin reads, each as the person it is for.

import type { KindName } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { tidyPlugin } from "./plugin.ts";

/** Every session below a place, the one longest at rest first. */
export const AllSessions = tidyPlugin.selection("sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	sort: [{ by: "touchedAt", dir: "asc" }],
});

/** Every project below a place, by name. */
export const AllProjects = tidyPlugin.selection("projects", {
	kinds: [Project],
	depth: "below",
	sort: [{ by: "name", dir: "asc" }],
});

/**
 * The conversations with other coding agents (this repository's Harnesses and Antigravity plugins, by their kinds'
 * names: neither need be installed). Whether one works isn't told, so a session that holds one is left.
 */
export const Handed = tidyPlugin.selection("handed", {
	kinds: ["edgardo.harnesses.conversation", "edgardo.antigravity.conversation"].map((name) => ({
		name: name as KindName,
	})),
	depth: "everything",
	sort: [],
});

/** Every machine of this Pi, wherever it stands. */
export const AllMachines = tidyPlugin.selection("machines", {
	kinds: { implementing: Machine },
	depth: "everything",
	sort: [],
});

/** The Captains plugin's place: what stands in one is its captain's to archive. */
export const CAPTAIN = "edgardo.captains.captain";

/** The coding app's mark on a session the person pinned. */
export const PINNED = "pi.coding.pinned";
