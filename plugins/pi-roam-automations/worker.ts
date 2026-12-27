// The plugin on a session's worker: the agents' tools, and what tells the server how a run stands.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { SessionHarness, switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { AutomationTools, SWITCHES } from "./contract.ts";
import { automationsPlugin } from "./plugin.ts";
import { reminderTools } from "./reminder-tools.ts";
import { serveRunReader } from "./run-reader.ts";
import { automationTools, DESCRIPTION, INSTRUCTIONS } from "./tools.ts";

export default defineFacet((host, self) => {
	serveRunReader(host);
	// A registry is read from an object's `self`.
	contribute(host, automationsPlugin.id("agent"), (own) => {
		const harness = own.registry(SessionHarness);
		switchedTools(own, AutomationTools, [...automationTools(harness), ...reminderTools(harness)]);
	});
	switchesTools(self, AutomationTools, {
		description: DESCRIPTION,
		instructions: INSTRUCTIONS,
		names: SWITCHES,
		seed: "Automations",
		scope: "main",
	});
});
