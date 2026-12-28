// The plugin on the server: what archives and restores, the people's and the agents' objects, the kinds, and the mark.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import {
	PersonsRemoved,
	serveMarks,
	serveRequestTypes,
	serveSelections,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { serveAgents } from "./agents.ts";
import { Keep, SWITCHES, TidyPage, TidyTools } from "./contract.ts";
import { serveEngine } from "./engine.ts";
import { serveMine } from "./mine.ts";
import { tidyPlugin } from "./plugin.ts";
import { Proposal } from "./proposal.ts";
import { AllMachines, AllProjects, AllSessions, Handed } from "./selections.ts";
import { ByMark } from "./snoozes.ts";
import { serveStore, TidyStore } from "./store.ts";

const ToolSwitches = tidyPlugin.thingValue(TidyTools, "switches", switchesValue(SWITCHES));

export default defineFacet((host, self) => {
	serveStore(host);
	serveEngine(host);
	serveMine(host);
	serveAgents(host);
	serveMarks(host, [Keep]);
	serveSelections(host, [AllSessions, AllProjects, AllMachines, Handed, ByMark]);
	thingServer(host, TidyPage, { implement: () => ({}) });
	serveToolSwitches(host, TidyTools, SWITCHES, ToolSwitches);
	serveRequestTypes(self, [Proposal]);
	contribute(host, tidyPlugin.id("forget"), (own) => {
		const store = own.get(TidyStore, {});
		own.contribute(SessionRemoved, async (session, ctx) => void (await store.forgetSession({ session }, ctx)));
		own.contribute(PersonsRemoved, async (persons, ctx) => {
			await store.forgetPersons({ persons: [...persons] }, ctx);
		});
	});
});
