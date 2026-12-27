// The plugin's names. A module of its own that imports nothing of the plugin's, so every file imports it without a cycle.

import { plugin } from "@earendil-works/pi-roam/v1";

export const checklistPlugin = plugin("edgardo.checklist");
