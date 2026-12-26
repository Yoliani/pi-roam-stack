import { editor, obj, plugin } from "@earendil-works/pi-roam/v1";

/** The Captains plugin's place, by its kind's name. */
export const Captain = plugin("edgardo.captains").workspace("captain", {
	leaf: false,
	make: { atLeast: editor },
	input: obj({}),
});
