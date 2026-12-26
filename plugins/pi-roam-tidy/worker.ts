// The plugin on a session's worker: the agents' tools, and the last look the server has at the session.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { SWITCHES, TidyTools } from "./contract.ts";
import { serveLastLook } from "./last-look.ts";
import { tidyPlugin } from "./plugin.ts";
import { DESCRIPTION, TOOLS } from "./tools.ts";

export default defineFacet((host, self) => {
	serveLastLook(host);
	contribute(host, tidyPlugin.id("agent"), (own) => switchedTools(own, TidyTools, TOOLS));
	switchesTools(self, TidyTools, { description: DESCRIPTION, names: SWITCHES, seed: "Tidy", scope: "main" });
});
