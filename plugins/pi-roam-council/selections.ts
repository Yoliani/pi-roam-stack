// The councils the page lists.

import { CouncilKind } from "./contract.ts";
import { councilPlugin } from "./plugin.ts";

/** Every council below a place, by name. */
export const AllCouncils = councilPlugin.selection("councils", {
	kinds: [CouncilKind],
	depth: "below",
	sort: [{ by: "name", dir: "asc" }],
});
