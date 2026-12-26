// The server: the switch of the agents' tool, a value per place. Everything else is the page's and the session worker's.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { GenuiToolsKind, TOOL_SWITCHES } from "./contract.ts";
import { genuiPlugin } from "./plugin.ts";

const Switches = genuiPlugin.thingValue(GenuiToolsKind, "switches", switchesValue(TOOL_SWITCHES));

// roam-test: keeps no state
export default defineFacet((host) => {
	serveToolSwitches(host, GenuiToolsKind, TOOL_SWITCHES, Switches);
});
