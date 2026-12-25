// The maker of the plugin's names: each is `<name>.<short>`. A module of its own that imports nothing of the plugin's,
// so every file declaring a name imports it without a cycle.

import { plugin } from "@earendil-works/pi-roam/v1";

/** The maker of the plugin's names. */
export const captainsPlugin = plugin("edgardo.captains");

/**
 * The plugin as a maker and an author. It makes a captain's sessions: a captain's agent has a role in its own session
 * alone, so a session made in its name in the place above would be refused every machine.
 */
export const CAPTAINS = { kind: "plugin", plugin: captainsPlugin.name, name: "Captains" } as const;
