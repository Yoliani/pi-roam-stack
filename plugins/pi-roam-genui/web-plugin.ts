// The plugin's names on the page: the panel's place in a session's area, and what the person did in a drawing.

import type { JsonValue } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";

const genuiWeb = plugin("edgardo.genui");

/** Its name is `PANEL_PART`, which the worker opens it by. */
export const PanelPane = genuiWeb.sidePart<undefined>("panel");

export type Kept = Readonly<Record<string, JsonValue>>;

/** Per drawing, by its parts: what was picked, filled in, sorted or opened. Kept in this browser. */
export const KeptSlot = genuiWeb.pageSlot<Kept>("kept", {
	initial: {},
	stored: {
		version: 1,
		// Each part checks its own value as it reads it (`useKept`).
		parse: (value) =>
			typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Kept) : undefined,
	},
});
