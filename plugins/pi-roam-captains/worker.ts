// The plugin on a session's worker. A session in a captain's place holds the captain's crew thing from above: the
// captain's own chat gets the directing tools, any other session there reports each of its runs. A session elsewhere
// gets only the tool that makes a captain. The tasks are installed everywhere, so stored ones always resume.

import {
	type Ctx,
	contribute,
	defineFacet,
	type PiRoamPrincipal,
	type SessionId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { chord, type PromptSection, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import {
	againWhen,
	getThingWith,
	type HeldThing,
	SessionHarness,
	SessionSettings,
	shownText,
	thingHarness,
	workspaceTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { Captain, CrewKind, type Files } from "./contract.ts";
import { captainsPlugin } from "./plugin.ts";
import { Remind, reminderTools } from "./reminders.ts";
import { Delivery, Report, reportHooks } from "./reports.ts";
import { captainText, crewText } from "./texts.ts";
import { crewTools, makeCaptain } from "./tools.ts";

const TASKS = [Remind, Report, Delivery];

export default defineFacet((host) => {
	// Registries are read from an object's `self`.
	contribute(host, captainsPlugin.id("agent"), (self) => {
		const { session } = self.registry(WorkerRuntime).value;
		const settings = self.registry(SessionSettings);
		const harness = self.registry(SessionHarness);
		const main = () => (settings.value?.known === true ? settings.value.main : undefined);
		workspaceTools(self, Captain, {
			description: "Captains: long-lived agents that direct a crew of sessions on the machines you pick.",
			tools: ({ here }) => [makeCaptain(here)],
		});
		thingHarness(self, CrewKind, (things, { here, agent }) => {
			const crew = things.at(-1);
			const read = crew === undefined ? undefined : withTicks(crew.ref, "read");
			if (crew === undefined || read === undefined) return { tasks: TASKS };
			// The captain's chat is named right after its make: the part is given again then.
			const again = againWhen([read.captain], (captain) => captain);
			const captain = read.captain.value;
			if (captain === null) return { tasks: TASKS, again };
			if (captain !== session)
				return {
					tasks: TASKS,
					again,
					hooks: reportHooks(crew.thing, main, harness),
					prompt: [crewSection(crew, captain)],
				};
			return {
				tasks: TASKS,
				again,
				description: "Your crew: start, message, read and stop its sessions, and reminders that wake you.",
				tools: [...crewTools(crew.thing, here, agent), ...reminderTools(harness)],
				prompt: [captainSection(crew)],
			};
		});
	});
});

type Crew = HeldThing<typeof CrewKind>;

const readOf = (crew: Crew) => withTicks(crew.ref, "read");

/** What the captain reads in every request: how it works, its limit now, then its rules as they are now. */
function captainSection(crew: Crew): PromptSection {
	return withRules("captain", crew, "rules", (files) => captainText(files, readOf(crew)?.limit.value));
}

/** What a crew session reads in every request: who leads it, its role, then the crew's rules as they are now. */
function crewSection(crew: Crew, captain: SessionId): PromptSection {
	return withRules("crew", crew, "crewRules", () => crewText(captain, readOf(crew)?.role.value ?? null));
}

/** Section `key`: `text`, then the document `file` names. */
function withRules(
	key: string,
	crew: Crew,
	file: "rules" | "crewRules",
	text: (files: Files) => string,
): PromptSection {
	return {
		key,
		render: async ({ shown }, context) => {
			const files = readOf(crew)?.files.value ?? null;
			if (files === null) return shownText(shown, key);
			let rules: string;
			try {
				rules = await chord(async (ctx) => readRules(files[file], ctx), context);
			} catch (error) {
				if (context.abortSignal?.aborted === true) throw error;
				// Deleted, or not to be read now: the text shown last, else the section without rules.
				return shownText(shown, key) ?? text(files);
			}
			return rules.trim() === "" ? text(files) : `${text(files)}\n\n<rules>\n${rules.trim()}\n</rules>`;
		},
	};
}

async function readRules(document: Files["rules"], ctx: Ctx<PiRoamPrincipal>): Promise<string> {
	return (await (await getThingWith(DocumentKind, document, "read", ctx)).readText({}, ctx)).markdown;
}
