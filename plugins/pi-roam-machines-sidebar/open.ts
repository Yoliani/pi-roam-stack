// The folds of the Machines section, kept per person and device, apart from the usual tree's.

import { bool } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";

export const web = plugin("edgardo.machines");

/** Whether each machine, and each project under it, is open. */
export const Open = web.pageSlot<boolean>("open", { initial: true, stored: { version: 1, schema: bool() } });
