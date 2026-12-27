// What is kept per person: whether captains offer their crew's card, and the order their sidebar lists captains in.

import { arr, bool, WorkspaceId } from "@earendil-works/pi-roam/v1";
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
