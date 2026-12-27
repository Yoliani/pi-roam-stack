// The agents' tools for a person's reminders, apart from those that have an agent woken (`tools.ts`): their names say
// `person` and `reminder`, and each says that no agent wakes.

import { arr, described, type JsonValue, lit, obj, SessionRequestReceipt, union } from "@earendil-works/pi-roam/v1";
import { chord, raiseAsAgents } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, type OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { askedBy } from "./asker.ts";
import { AgentReminder, AgentReminders, lineOf, type ReminderDraft, ReminderId, Text } from "./reminder.ts";
import { ReminderProposal } from "./reminder-proposal.ts";
import { toolName } from "./tools.ts";
import { ReminderWhen } from "./when.ts";

/** The tools; `harness` is the session's, open while one runs. */
export function reminderTools(harness: { readonly value: OpenHarness | undefined }) {
	return [
		defineTool({
			name: toolName("remind-person"),
			description:
				'Reminds the PERSON who asks you: "remind me tomorrow at 9 to call the bank". Pi shows them `text` when it is due, ' +
				"until they deal with it. It wakes no agent, you neither, and costs nothing: you don't hear of it again. To have " +
				`yourself woken to do something, use ${toolName("schedule")}. It is set at once when a person wrote to you last: ` +
				"the answer is `set`; tell them its `text` and `when`. If an agent, an automation or a plugin wrote last, people " +
				"get a card to accept it: the answer is `proposed`; say so, and end your turn.",
			parameters: obj({
				text: described(Text, 'What to remind them of, in their words and language, one line: "Call the bank".'),
				when: described(
					ReminderWhen,
					'`{ kind: "once", day: "2027-01-05", time: "09:00", zone }` or `{ kind: "clock", time: "09:00", days: ["mon"], zone }` ' +
						'for every week on those days; `zone` is the person\'s time zone, such as "Europe/Madrid".',
				),
			}),
			structuredOutputSchema: union([
				obj({ kind: lit("set"), reminder: AgentReminder }),
				obj({ kind: lit("proposed"), receipt: SessionRequestReceipt }),
			]),
			scope: "main",
			execute: async ({ text, when }, api, context) => {
				const draft: ReminderDraft = { text: lineOf(text), when };
				const asker =
					harness.value === undefined ? undefined : await askedBy(harness.value, api.conversationId, context);
				const { set, session } = await chord(
					async (ctx) => (await ctx.get(AgentReminders, {})).remind({ draft, asker: asker ?? null }, ctx),
					context,
				);
				if (set !== null) return answered({ kind: "set", reminder: set });
				// Cast: every field came through its schema, so all of it is JSON.
				const input = { draft, session } as { draft: ReminderDraft; session: typeof session } & JsonValue;
				const receipt = await raiseAsAgents(
					ReminderProposal,
					// To all who may write here: whoever wrote last, if a person, may not, so they couldn't answer.
					{ input, why: "It reminds whoever accepts it" },
					context,
				);
				return answered({ kind: "proposed", receipt });
			},
		}),
		defineTool({
			name: toolName("list-reminders"),
			description:
				"The reminders for people that you set in this session and that stand as you set them: `next` is when each shows, " +
				"`due` whether it shows now. Not those people wrote or changed, nor your own wake-ups " +
				`(${toolName("list")}).`,
			parameters: obj({}),
			structuredOutputSchema: obj({ reminders: arr(AgentReminder) }),
			scope: "main",
			replay: "safe",
			execute: async (_args, _api, context) =>
				answered(await chord(async (ctx) => (await ctx.get(AgentReminders, {})).list({}, ctx), context)),
		}),
		defineTool({
			name: toolName("remove-reminder"),
			description: "Removes a reminder for a person that you set in this session, when they ask you to.",
			parameters: obj({ reminder: described(ReminderId, `From ${toolName("list-reminders")}.`) }),
			structuredOutputSchema: obj({}),
			scope: "main",
			execute: async (args, _api, context) => {
				await chord(async (ctx) => (await ctx.get(AgentReminders, {})).remove(args, ctx), context);
				return answered({});
			},
		}),
	];
}
