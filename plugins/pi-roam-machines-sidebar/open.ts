// The folds of the Machines section, kept per person and device, apart from the usual tree's.

import { bool, str } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";

export const web = plugin("edgardo.machines");

/** Whether each machine, and each project under it, is open. */
export const Open = web.pageSlot<boolean>("open", { initial: true, stored: { version: 1, schema: bool() } });

/** Where a session of a project of several places was started last (a member's id), by the project's first member. */
export const LastPlace = web.pageSlot<string>("last-place", { initial: "", stored: { version: 1, schema: str() } });
