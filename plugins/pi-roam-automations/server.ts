// The plugin on the server: the automations and what runs them, the people's and the agents' objects, and the kinds.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { PersonsRemoved, serveRequestTypes, serveSelections, thingServer } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { serveAgents } from "./agents.ts";
import { AutomationsPage, AutomationTools, SWITCHES } from "./contract.ts";
import { serveEngine } from "./engine.ts";
import { serveMine } from "./mine.ts";
import { automationsPlugin } from "./plugin.ts";
import { Proposal } from "./proposal.ts";
import { AllSessions } from "./selections.ts";
import { AutomationStore, serveStore } from "./store.ts";
import { serveWoken } from "./wakes.ts";

const ToolSwitches = automationsPlugin.thingValue(AutomationTools, "switches", switchesValue(SWITCHES));

export default defineFacet((host, self) => {
	serveStore(host);
	serveEngine(host);
	serveMine(host);
	serveAgents(host);
	serveWoken(host);
	thingServer(host, AutomationsPage, { implement: () => ({}) });
	serveToolSwitches(host, AutomationTools, SWITCHES, ToolSwitches);
	serveRequestTypes(self, [Proposal]);
	serveSelections(host, [AllSessions]);
	contribute(host, automationsPlugin.id("forget"), (own) => {
		const store = own.get(AutomationStore, {});
		own.contribute(SessionRemoved, async (session, ctx) => void (await store.forgetSession({ session }, ctx)));
		own.contribute(PersonsRemoved, async (persons, ctx) => {
			await store.forgetPersons({ persons: [...persons] }, ctx);
		});
	});
});
