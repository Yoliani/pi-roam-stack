// The agents' tools. `schedule` and those after it act on what the session's agents set for their own session;
// `propose` asks a person for anything beyond it.

import {
	agentTool,
	arr,
	bool,
	type Context,
	described,
	forbidden,
	invalid,
	type JsonValue,
	obj,
	opt,
	SessionId,
	SessionRequestReceipt,
	str,
	Workspace,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { LocationChoiceInput } from "@earendil-works/pi-roam/v1/sessions";
import { type ConversationId, chord, raiseAsAgents } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, type OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { isAskedByPerson } from "./asker.ts";
import { AutomationTools } from "./contract.ts";
import { hidesIn } from "./hidden.ts";
import { AgentAutomations, AgentRow, AutomationId, Name, Task, type TimedDraft } from "./own.ts";
import { Proposal } from "./proposal.ts";
import { TimedWhen } from "./when.ts";

export const toolName = (verb: string) => agentTool(AutomationTools.name, verb);

export const DESCRIPTION =
	"Automations: tasks that run by themselves, once, every so often or on a clock. Set them for your own session, or propose one that starts a new session each time. Also reminders for a person, which wake no agent: remind_person.";

/** What every tool here needs, for `api()`. */
export const INSTRUCTIONS =
	'`when` is one of `{ kind: "once", day: "2027-01-05", time: "09:00", zone }`, `{ kind: "every", minutes }` (15 or ' +
	'more) and `{ kind: "clock", time: "09:00", days: ["mon", "tue"], zone }`; `zone` is the person\'s time zone, such as ' +
	'"Europe/Madrid", and a clock keeps its hour when the clocks change. Write a task for a later you who remembers nothing. ' +
	"Two different things: `schedule` and `propose` have an AGENT work later, at a cost; `remind_person` only shows a line " +
	'to a PERSON. "Remind me to call the bank" is `remind_person`; "look at the build again at five" is `schedule`.';

const OwnTask = described(Task, "What each run asks you, complete in itself.");
const TheWhen = described(TimedWhen, "When it runs (see this namespace's instructions).");
const Which = described(AutomationId, `From ${toolName("schedule")} or ${toolName("list")}.`);

const held = <T>(act: (own: Own, ctx: Ctx) => Promise<T>, context: Parameters<typeof chord>[1]) =>
	chord(async (ctx) => act(await ctx.get(AgentAutomations, {}), ctx), context);
type Ctx = Parameters<Parameters<typeof chord>[0]>[0];
type Own = Awaited<ReturnType<typeof ownOf>>;
const ownOf = (ctx: Ctx) => ctx.get(AgentAutomations, {});

/** The tools; `harness` is the session's, open while one runs. */
export function automationTools(harness: { readonly value: OpenHarness | undefined }) {
	const checkAsked = async (conversation: ConversationId, context: Context) => {
		if (harness.value !== undefined && (await isAskedByPerson(harness.value, conversation, context))) return;
		throw forbidden(
			"automations: no person asked for this: the last message to you is from an agent, an automation or a plugin. " +
				`Use ${toolName("propose")}: a person decides.`,
		);
	};
	return [
		defineTool({
			name: toolName("schedule"),
			description:
				`Has you, the agent, woken in this session with \`task\` (to remind a person: ${toolName("remind-person")}): once ` +
				"(5 minutes from now at the soonest), every so many minutes, or " +
				"on a clock. All that you set here run at least 15 minutes apart: one that comes sooner is put off. A run waits " +
				"behind work under way, and is left out while the last one still goes on. After 3 failed runs in a row it " +
				"pauses. At most 10 per session. Refused where it isn't certain that a person started the session, when no " +
				"person asked you for it, and while something a person " +
				`paused stands here. For a new session each time, use ${toolName("propose")}.`,
			parameters: obj({ name: described(Name, "A short name people see."), task: OwnTask, when: TheWhen }),
			structuredOutputSchema: AgentRow,
			scope: "main",
			execute: async (args, api, context) => {
				await checkAsked(api.conversationId, context);
				return answered(await held((own, ctx) => own.schedule(args, ctx), context));
			},
		}),
		defineTool({
			name: toolName("propose"),
			description:
				"Asks a person to approve an automation that starts a new session for each run, or wakes another session. They " +
				"see all of it. Approved, it is theirs and runs with their rights: you can't change it later. Give `place`, " +
				"for a new session there each time, or `session`, to wake that one. Answers a receipt at once: end your turn, " +
				"you are told what they decided.",
			parameters: obj({
				name: described(Name, "A short name people see, also the name of each new session."),
				task: described(Task, "What each run is asked, complete in itself: a new session knows nothing else."),
				when: TheWhen,
				place: opt(
					described(
						WorkspaceId,
						`The project or place the new sessions go in: \`workspace\` of a row of ${agentTool(Workspace.name, "workspaces")}.`,
					),
				),
				session: opt(described(SessionId, `The session to wake, from ${agentTool(Workspace.name, "workspaces")}.`)),
				location: opt(
					described(LocationChoiceInput, "With `place`: the machine and folder. Left out: the place's own."),
				),
				model: opt(
					described(
						ModelChoice,
						`With \`place\`: \`provider\` and \`model\` of a row of ${agentTool(ModelProvider.name, "models")}, and a ` +
							"`thinking` level. Left out: the place's own.",
					),
				),
				archive: opt(
					described(
						bool(),
						"With `place`: whether each new session is archived once its run is done and nothing in it waits. Left out: yes.",
					),
				),
				why: described(str({ min: 1, max: 400 }), "Why, in a sentence, for the person."),
			}),
			structuredOutputSchema: SessionRequestReceipt,
			scope: "main",
			execute: async ({ name, task, when, place, session, location, model, archive, why }, _api, context) => {
				if ((place === undefined) === (session === undefined))
					throw invalid("args", "automations: give either `place` or `session`");
				if (session !== undefined && (location !== undefined || model !== undefined))
					throw invalid("args", "automations: `location` and `model` go with `place`: a session has its own");
				// The task shows them marked; these two stand in lines that Pi draws.
				if (hidesIn(name) + hidesIn(why) > 0)
					throw invalid(
						"args",
						"automations: `name` and `why` may hold no invisible or direction-changing characters",
					);
				await held((own, ctx) => own.check({ when }, ctx), context);
				const target =
					session !== undefined
						? ({ kind: "session", session } as const)
						: ({ kind: "new", place: place!, location: location ?? null, model: model ?? null } as const);
				// Cast: every field came through its schema, so all of it is JSON.
				const input = { draft: { name, task, when, target, archive: archive ?? true } } as {
					draft: TimedDraft;
				} & JsonValue;
				return answered(await raiseAsAgents(Proposal, { input, why }, context));
			},
		}),
		defineTool({
			name: toolName("list"),
			description:
				'The automations set in this session: each with its next run (`null`: none) and its last, and `paused`: `""` ' +
				"while it runs, else why not. Those of people aren't here.",
			parameters: obj({}),
			structuredOutputSchema: obj({ automations: arr(AgentRow) }),
			scope: "main",
			replay: "safe",
			execute: async (_args, _api, context) => answered(await held((own, ctx) => own.list({}, ctx), context)),
		}),
		defineTool({
			name: toolName("change"),
			description: "Changes an automation of this session, when a person asked you to: only the fields given.",
			parameters: obj({ automation: Which, name: opt(Name), task: opt(OwnTask), when: opt(TheWhen) }),
			structuredOutputSchema: AgentRow,
			scope: "main",
			execute: async (args, api, context) => {
				await checkAsked(api.conversationId, context);
				return answered(await held((own, ctx) => own.change(args, ctx), context));
			},
		}),
		defineTool({
			name: toolName("pause"),
			description: `Pauses an automation of this session until ${toolName("resume")}.`,
			parameters: obj({ automation: Which }),
			structuredOutputSchema: AgentRow,
			scope: "main",
			execute: async (args, _api, context) => answered(await held((own, ctx) => own.pause(args, ctx), context)),
		}),
		defineTool({
			name: toolName("resume"),
			description:
				"Resumes an automation you paused; what came due meanwhile is not made up for. One a person paused, or that " +
				"paused after failures, only a person resumes.",
			parameters: obj({ automation: Which }),
			structuredOutputSchema: AgentRow,
			scope: "main",
			execute: async (args, _api, context) => answered(await held((own, ctx) => own.resume(args, ctx), context)),
		}),
		defineTool({
			name: toolName("remove"),
			description: "Removes an automation of this session, with its history; not one a person paused.",
			parameters: obj({ automation: Which }),
			structuredOutputSchema: obj({}),
			scope: "main",
			execute: async (args, _api, context) => {
				await held((own, ctx) => own.remove(args, ctx), context);
				return answered({});
			},
		}),
	];
}
