// The plugin on a session's worker. A session in a captain's place holds the captain's crew thing from above: the
// captain's own chat gets the directing tools, any other session there reports each of its runs and what it spent. A session elsewhere
// gets only the tool that makes a captain. The tasks are installed everywhere, so stored ones always resume.

import {
	type Ctx,
	contribute,
	defineFacet,
	type PiRoamPrincipal,
	type SessionId,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { chord, hook, type PromptSection, ToolTask, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import {
	againAll,
	againWhen,
	getThingWith,
	type HeldThing,
	SessionHarness,
	SessionSettings,
	shownText,
	thingHarness,
	workspaceTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { BoardDelivery, boardHooks, boardTool, postTool } from "./board-worker.ts";
import { Captain, type CrewId, CrewKind, type Files } from "./contract.ts";
import { learnTool, rulesHook } from "./learn.ts";
import { captainsPlugin } from "./plugin.ts";
import { serveProof } from "./proof-worker.ts";
import { Remind, reminderTools } from "./reminders.ts";
import { Delivery, Report, reportHooks } from "./reports.ts";
import { Fresh, Quiet, restedTool, restHooks } from "./rest.ts";
import { spendingHooks, spendingTeller, type Teller } from "./spending.ts";
import { serveTagWorker, tagHooks } from "./tag-worker.ts";
import { captainText, crewText } from "./texts.ts";
import { crewTools, makeCaptain } from "./tools.ts";

const TASKS = [Remind, Report, Delivery, Quiet, Fresh, BoardDelivery];

export default defineFacet((host, self) => {
	/** The captain whose own chat this session is. */
	let own: WorkspaceId | undefined;
	serveTagWorker(host, self, () => own);
	serveProof(host);
	// Registries are read from an object's `self`.
	contribute(host, captainsPlugin.id("agent"), (self) => {
		const { session, host: worker } = self.registry(WorkerRuntime).value;
		const settings = self.registry(SessionSettings);
		const harness = self.registry(SessionHarness);
		const tellers = new Map<CrewId, Teller>();
		const tellerOf = (crew: CrewId) => {
			const teller = tellers.get(crew) ?? spendingTeller(crew, harness, worker);
			tellers.set(crew, teller);
			return teller;
		};
		const main = () => (settings.value?.known === true ? settings.value.main : undefined);
		workspaceTools(self, Captain, {
			description: "Captains: long-lived agents that direct a crew of sessions on the machines you pick.",
			tools: ({ here }) => [makeCaptain(here)],
		});
		thingHarness(self, CrewKind, (things, { here, agent }) => {
			own = undefined;
			const crew = things.at(-1);
			const read = crew === undefined ? undefined : withTicks(crew.ref, "read");
			if (crew === undefined || read === undefined) return { tasks: TASKS };
			// The captain's chat is named right after its make: the part is given again then.
			const again = againAll(
				againWhen([read.captain], (captain) => captain),
				// Its tool is there only while it starts fresh at all.
				againWhen([read.restAfter], (after) => after > 0),
				// The board's tools, hooks and texts are there only with a board.
				againWhen([read.boardNow], ({ cap }) => cap > 0),
			);
			const captain = read.captain.value;
			if (captain === null) return { tasks: TASKS, again };
			if (captain !== session) {
				const teller = tellerOf(crew.thing);
				const hasBoard = read.boardNow.value.cap > 0;
				const isBlind = read.role.value === "verifier";
				const board = () => readOf(crew)?.boardNow.value;
				return {
					tasks: TASKS,
					// Its role may be known only after its start.
					again: hasBoard
						? againAll(
								again,
								againWhen([read.role], (role) => role === "verifier"),
							)
						: again,
					...(hasBoard
						? {
								description: isBlind
									? "Your crew: warn it."
									: "Your crew's board: claim files, warn, ask and tell the other sessions; and read it.",
								tools: [postTool(crew.thing, agent, isBlind), ...(isBlind ? [] : [boardTool(crew.thing)])],
							}
						: {}),
					hooks: [
						// Before the report: it says first how far this session has read.
						...(hasBoard && !isBlind ? boardHooks({ crew: crew.thing, main, board }) : []),
						...reportHooks(crew.thing, main, harness),
						...spendingHooks(teller),
					],
					// As it joins and as its worker starts: what an earlier one had no time to tell.
					effect: async () => teller.tell(),
					prompt: [crewSection(crew, captain)],
				};
			}
			own = here.info.value.parent ?? undefined;
			return {
				tasks: TASKS,
				again,
				description:
					"Your crew: start, message, read and stop its sessions; your goal and its progress; and reminders that wake you.",
				tools: [
					...crewTools(crew.thing, here, agent),
					...reminderTools(harness),
					...(read.restAfter.value > 0 ? [restedTool(harness)] : []),
					learnTool(crew.thing, () => own, harness),
					...(read.boardNow.value.cap > 0 ? [boardTool(crew.thing)] : []),
				],
				hooks: [
					...guardHooks(crew),
					...tagHooks(crew.thing, main, worker),
					...restHooks({
						crew: crew.thing,
						main,
						harness,
						isOn: () => (readOf(crew)?.restAfter.value ?? 0) > 0,
						resting: () => readOf(crew)?.resting.value === true,
						plan: () => readOf(crew)?.files.value?.plan,
					}),
					// After what a quiet turn refuses, which says more.
					rulesHook(crew.thing, () => {
						const files = readOf(crew)?.files.value;
						return files ? [files.rules, files.crewRules] : [];
					}),
				],
				prompt: [captainSection(crew)],
			};
		});
	});
});

type Crew = HeldThing<typeof CrewKind>;

/**
 * While the captain has access that was given to it, each of its tool calls asks first whether that still stands: from
 * the moment somebody else is let in, it does nothing more with it. Not to be told, it doesn't act.
 */
function guardHooks(crew: Crew) {
	return [
		hook(ToolTask, {
			beforeTool: async (_call, _api, context) => {
				if (readOf(crew)?.guarded.value !== true) return undefined;
				try {
					const { why } = await chord(
						async (ctx) => (await getThingWith(CrewKind, crew.thing, "work", ctx)).standing({}, ctx),
						context,
					);
					if (why === "") return undefined;
				} catch (error) {
					if (context.abortSignal?.aborted === true) throw error;
					return { block: "captains: whether your access still stands can't be read now. Try again in a moment." };
				}
				return {
					block:
						"captains: your access outside your place was just taken back, as someone else could steer you or your " +
						"chat changed. Nothing was done. Go on within your place, and tell your person.",
				};
			},
		}),
	];
}

const readOf = (crew: Crew) => withTicks(crew.ref, "read");

/** What the captain reads in every request: how it works, its limit and goal now, then its rules as they are now. */
function captainSection(crew: Crew): PromptSection {
	return withRules("captain", crew, "rules", (files) => {
		const read = readOf(crew);
		return captainText(
			files,
			read?.limit.value,
			read?.goals.value,
			read?.decisions.value ?? undefined,
			(read?.boardNow.value.cap ?? 0) > 0,
		);
	});
}

/** What a crew session reads in every request: who leads it, its role, then the crew's rules as they are now. */
function crewSection(crew: Crew, captain: SessionId): PromptSection {
	return withRules("crew", crew, "crewRules", () => {
		const read = readOf(crew);
		return crewText(captain, read?.role.value ?? null, (read?.boardNow.value.cap ?? 0) > 0);
	});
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
