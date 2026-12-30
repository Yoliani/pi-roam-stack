// What is kept per person: whether captains offer their crew's card, and the order and the groups their sidebar lists
// captains in.

import { arr, bool, obj, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { CaptainGroup } from "./groups.ts";
import { captainsPlugin } from "./plugin.ts";

export const CrewCardOffered = captainsPlugin.preference<boolean>("crew-card", {
	version: 1,
	schema: bool(),
	default: true,
});

/** The captains in the person's own order, those archived among them; empty: by name. */
export const CaptainOrder = captainsPlugin.preference<WorkspaceId[]>("order", {
	version: 1,
	schema: arr(WorkspaceId),
	default: [],
});

/** The person's groups of captains, in their order (`groups.ts`). A key of its own: an older version leaves it as it is. */
export const CaptainGroups = captainsPlugin.preference<CaptainGroup[]>("groups", {
	version: 1,
	schema: arr(obj({ id: str(), name: str(), captains: arr(WorkspaceId) })),
	default: [],
});
