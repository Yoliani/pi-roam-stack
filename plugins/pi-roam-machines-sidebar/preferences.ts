// What a person chose for their sidebar, kept on the server: the same on each of their devices.

import { arr, bool, obj, str } from "@earendil-works/pi-roam/v1";
import { DESCRIPTION_MAX, MOST } from "./looks.ts";
import { MOST_SHOWN } from "./nesting.ts";
import { machinesPlugin } from "./plugin.ts";

/** One group for each machine, as before 0.4.0, in place of Projects and Chats. */
export const ByMachine = machinesPlugin.preference<boolean>("by-machine", {
	version: 1,
	schema: bool(),
	default: false,
});

/** Whether the usual tree of places stands below, behind "All places". */
export const AllPlaces = machinesPlugin.preference<boolean>("all-places", {
	version: 1,
	schema: bool(),
	default: false,
});

/** Which projects are one, where the person said so (`joining.ts`). */
export const Joined = machinesPlugin.preference<{ project: string; group: string }[]>("joined", {
	version: 1,
	schema: arr(obj({ project: str({ max: 100 }), group: str({ max: 100 }) }), { max: 1_000 }),
	default: [],
});

/** The icons and colours the person gave their projects (`looks.ts`). What a later version adds to them stays valid here. */
export const Looks = machinesPlugin.preference<{ project: string; icon: string; color: string }[]>("looks", {
	version: 1,
	schema: arr(obj({ project: str({ max: 100 }), icon: str({ max: 100 }), color: str({ max: 40 }) }), { max: MOST }),
	default: [],
});

/** Which projects the person shows inside others (`nesting.ts`). A key of its own: 0.5.0 leaves it as it is. */
export const Inside = machinesPlugin.preference<{ project: string; parents: string[] }[]>("inside", {
	version: 1,
	schema: arr(obj({ project: str({ max: 100 }), parents: arr(str({ max: 100 }), { max: 50 }) }), { max: MOST_SHOWN }),
	default: [],
});

/**
 * What the person wrote their projects are for (`looks.ts`). A key of its own, beside `Looks`: a version without it
 * leaves both as they are.
 */
export const Descriptions = machinesPlugin.preference<{ project: string; description: string }[]>("descriptions", {
	version: 1,
	schema: arr(obj({ project: str({ max: 100 }), description: str({ max: DESCRIPTION_MAX }) }), { max: MOST }),
	default: [],
});
