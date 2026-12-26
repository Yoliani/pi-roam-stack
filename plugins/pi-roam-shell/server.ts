// The plugin on the server: the commands and what runs them, the agents' and the people's objects, and the tools' kind.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { serveAgents } from "./agents.ts";
import { ShellTools, SWITCHES } from "./contract.ts";
import { EngineNow, serveEngine } from "./engine.ts";
import { servePeople } from "./people.ts";
import { shellPlugin } from "./plugin.ts";
import { CommandStore, serveStore } from "./store.ts";

const ToolSwitches = shellPlugin.thingValue(ShellTools, "switches", switchesValue(SWITCHES));

export default defineFacet((host) => {
	serveStore(host);
	serveEngine(host);
	serveAgents(host);
	servePeople(host);
	serveToolSwitches(host, ShellTools, SWITCHES, ToolSwitches);
	contribute(host, shellPlugin.id("forget"), (own) => {
		const store = own.get(CommandStore, {});
		const now = own.registry(EngineNow);
		own.contribute(SessionRemoved, async (session, ctx) => {
			await now.value?.stopAll(session);
			await store.forget({ session }, ctx);
		});
	});
});
