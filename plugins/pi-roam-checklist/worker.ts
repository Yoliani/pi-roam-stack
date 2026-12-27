// The plugin on a session's worker: the checklist itself, the agents' tools, and what tells the agent of people's changes.

import { contribute, defineFacet, until, withTicks } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { GenerationTask, hook } from "@earendil-works/pi-roam/v1/worker";
import {
	againWhen,
	managedPart,
	SessionHarness,
	SessionSettings,
	switchesTools,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { serveChecklist, teller } from "./book-doc.ts";
import { ChecklistTools, SWITCHES } from "./contract.ts";
import { checklistPlugin } from "./plugin.ts";
import { changeTool, checklistSection, readTool, setTool } from "./tools.ts";

export default defineFacet((host, self) => {
	serveChecklist(host);
	// A registry is read from an object's `self`.
	contribute(host, checklistPlugin.id("agent"), (own) => {
		const harness = own.registry(SessionHarness);
		const settings = own.registry(SessionSettings);
		const tell = teller(harness, settings);
		const main = () => (settings.value?.known ? settings.value.main : undefined);
		const tools = [setTool, changeTool, readTool];
		const prompt = [checklistSection(() => harness.value, main)];
		const hooks = [
			hook(GenerationTask, {
				// At a run's next step, however shortly before it a person changed the list.
				afterTools: async (_assistant, _results, api, context) => {
					if (conversationKey(api.conversationId) === main()) await tell.now(context);
					return undefined;
				},
			}),
		];
		// What was changed as the last worker stopped is told before anything else is sent.
		const ready = async (context: Parameters<typeof tell.now>[0]) => {
			await until(harness, (open) => open !== undefined, context);
			await tell.now(context);
		};
		thingHarness(own, ChecklistTools, (things) => {
			const nearest = things.at(-1);
			const use = nearest && withTicks(nearest.ref, "use");
			if (use === undefined) return {};
			const off = use.disabled.value;
			return {
				...(off.includes("keep") ? {} : { tools, prompt, hooks, ready }),
				...managedPart(off),
				again: againWhen([use.disabled], (now) => now.join()),
			};
		});
	});
	switchesTools(self, ChecklistTools, {
		description: "Checklist: reads the list of steps your set and change tools keep.",
		names: SWITCHES,
		seed: "Checklist",
		scope: "main",
	});
});
