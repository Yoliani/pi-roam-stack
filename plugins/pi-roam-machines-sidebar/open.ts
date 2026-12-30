// The folds of the sidebar's lists, kept per person and device, apart from the usual tree's.

import { bool } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";

export const web = plugin("edgardo.machines");

/** Whether Projects and Chats (`section:<name>`), each machine, and each project are open. */
export const Open = web.pageSlot<boolean>("open", { initial: true, stored: { version: 1, schema: bool() } });
