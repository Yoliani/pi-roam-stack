// What is kept per person: whether captains offer their crew's card.

import { bool } from "@earendil-works/pi-roam/v1";
import { captainsPlugin } from "./plugin.ts";

export const CrewCardOffered = captainsPlugin.preference<boolean>("crew-card", {
	version: 1,
	schema: bool(),
	default: true,
});
