import { editor, type IdOf, obj } from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import { boxPlugin } from "./plugin.ts";

/** A machine other than This device. */
export const Box = boxPlugin.thing("box", {
	implements: Machine,
	version: 1,
	make: { atLeast: editor },
	input: obj({}),
	ticks: {},
});
export type BoxId = IdOf<typeof Box>;
