// The plugin on a session's worker: the agents' tools, and what tells the server how a run stands.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { AutomationTools, SWITCHES } from "./contract.ts";
import { serveRunReader } from "./run-reader.ts";
import { automationTools, DESCRIPTION, INSTRUCTIONS } from "./tools.ts";

export default defineFacet((host, self) => {
	serveRunReader(host);
	switchedTools(self, AutomationTools, automationTools());
	switchesTools(self, AutomationTools, {
		description: DESCRIPTION,
		instructions: INSTRUCTIONS,
		names: SWITCHES,
		seed: "Automations",
		scope: "main",
	});
});
