// The server: whether the agents of a place keep a checklist. The lists are in each session's own store.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { ChecklistTools, SWITCHES } from "./contract.ts";
import { checklistPlugin } from "./plugin.ts";

const Switches = checklistPlugin.thingValue(ChecklistTools, "switches", switchesValue(SWITCHES));

// roam-test: keeps no state
export default defineFacet((host) => {
	serveToolSwitches(host, ChecklistTools, SWITCHES, Switches);
});
