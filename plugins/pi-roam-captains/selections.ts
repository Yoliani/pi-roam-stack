// The captains the sidebar lists.

import { Captain } from "./contract.ts";
import { captainsPlugin } from "./plugin.ts";

/** Every captain below a place, by name. */
export const AllCaptains = captainsPlugin.selection("captains", {
	kinds: [Captain],
	depth: "below",
	sort: [{ by: "name", dir: "asc" }],
});
