// Whether the section and each group of captains are open, kept per person and device as Pi's own folds are.

import { bool } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";

/** Whether a group is open, by its id (`""`: the captains in none). */
export const GroupOpen = plugin("edgardo.captains").pageSlot<boolean>("group-open", {
	initial: true,
	stored: { version: 1, schema: bool() },
});

/** Whether the whole section is open. */
export const SectionOpen = plugin("edgardo.captains").pageSlot<boolean>("section-open", {
	initial: true,
	stored: { version: 1, schema: bool() },
});
