// The maker of the plugin's names: each is `<name>.<short>`. It imports nothing of the plugin's.

import { bool, plugin } from "@earendil-works/pi-roam/v1";

export const previewsPlugin = plugin("edgardo.file-previews");

/** Whether this person sees previews. Without them everything is as Pi draws it. */
export const PreviewsShown = previewsPlugin.preference<boolean>("shown", {
	version: 1,
	schema: bool(),
	default: true,
});
