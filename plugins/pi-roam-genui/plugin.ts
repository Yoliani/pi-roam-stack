// The plugin's names. A module of its own that imports nothing of the plugin's, so every file imports it without a cycle.

import { plugin } from "@earendil-works/pi-roam/v1";

export const genuiPlugin = plugin("edgardo.genui");

/** The panel beside the chat, as a session's area names it. */
export const PANEL_PART = genuiPlugin.id("panel");
