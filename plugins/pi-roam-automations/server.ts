// The plugin on the server: the automations and what runs them, the people's and the agents' objects, and the kinds.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { PersonsRemoved, serveRequestTypes, serveSelections, thingServer } from "@earendil-works/pi-roam/v1/server";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { serveAgents } from "./agents.ts";
import { AutomationsPage, AutomationTools, SWITCHES } from "./contract.ts";
import { serveEngine } from "./engine.ts";
import { serveListeners } from "./github.ts";
import { serveMine } from "./mine.ts";
import { automationsPlugin } from "./plugin.ts";
import { Proposal } from "./proposal.ts";
import { ReminderProposal } from "./reminder-proposal.ts";
import { ReminderStore, serveReminderStore } from "./reminder-store.ts";
import { serveReminders } from "./reminders.ts";
import { AllSessions } from "./selections.ts";
import { AutomationStore, serveStore } from "./store.ts";
import { serveWoken } from "./wakes.ts";

/** Version 2 knows the reminders' tools, on where nobody switched them off; what was off before stays off. */
const ToolSwitches = automationsPlugin.thingValue(AutomationTools, "switches", {
	...switchesValue(SWITCHES),
	version: 2,
	// Cast: version 1 kept a list of the same kind, of fewer names.
	migrate: (old) => old as string[],
});

export default defineFacet((host, self) => {
	serveStore(host);
	serveEngine(host);
	serveMine(host);
	serveAgents(host);
	serveWoken(host);
	serveListeners(host);
	serveReminderStore(host);
	serveReminders(host);
	thingServer(host, AutomationsPage, { implement: () => ({}) });
	serveToolSwitches(host, AutomationTools, SWITCHES, ToolSwitches);
	serveRequestTypes(self, [Proposal, ReminderProposal]);
	serveSelections(host, [AllSessions]);
	contribute(host, automationsPlugin.id("forget"), (own) => {
		const store = own.get(AutomationStore, {});
		const reminders = own.get(ReminderStore, {});
		own.contribute(SessionRemoved, async (session, ctx) => void (await store.forgetSession({ session }, ctx)));
		own.contribute(PersonsRemoved, async (persons, ctx) => {
			await store.forgetPersons({ persons: [...persons] }, ctx);
			await reminders.forgetPersons({ persons: [...persons] }, ctx);
		});
	});
});
