// The maker of the plugin's names: each is `<name>.<short>`. A module of its own that imports nothing of the plugin's,
// so every file declaring a name imports it without a cycle.

import { plugin } from "@earendil-works/pi-roam/v1";

export const visualsPlugin = plugin("edgardo.visuals");

/** The agents' tool, as the transcript keeps its calls: a rename loses the drawings already made. */
export const SHOW_TOOL = "edgardo__visuals__show";
