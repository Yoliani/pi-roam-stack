// The maker of the plugin's names: each is `<name>.<short>`. It imports nothing of the plugin's, so every file can use it.

import { plugin } from "@earendil-works/pi-roam/v1";

export const visionPlugin = plugin("edgardo.vision");

/** The agents' tool, as transcripts keep its calls: never rename it. */
export const LOOK_TOOL = "edgardo__vision__look";
