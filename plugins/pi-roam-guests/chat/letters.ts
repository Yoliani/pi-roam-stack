// A captain's answer to a guest that wrote to it. It is a tool and not the captain's last words: those are for whoever is
// in the chat, such as its question whether it may do what the guest wants. Only what is given here goes out, once for
// each message; the server decides, and the chat shows what went.

import { bool, described, obj, str } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, type OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ANSWER_GUEST, ANSWER_MAX } from "../agent-text.ts";
import { Hub, LetterAnswer } from "../contract.ts";
import { LETTER_LASTS } from "../letters.ts";
import type { GuestsContext } from "../plugin.ts";
import { personWroteAt } from "./spoken.ts";

export const answerTool = (harness: { readonly value: OpenHarness | undefined }) =>
	defineTool({
		name: ANSWER_GUEST,
		description:
			"Answers a message a guest, an agent outside this Pi, wrote to you: once for each message, within a day. The " +
			"text leaves this Pi for xAI, with the guest's own message and nothing else of this chat. The chat shows it by " +
			"itself. `sent: false` says in `why` what to do.",
		parameters: obj({
			message: described(str({ min: 1, max: 100 }), "As the guest's message names it."),
			text: described(str({ min: 1, max: ANSWER_MAX }), "Markdown. Nothing private."),
		}),
		structuredOutputSchema: obj({ sent: bool(), why: str() }),
		scope: "main",
		execute: async ({ message, text }, api, context) => {
			const conversation = await harness.value?.durable.conversation(api.conversationId, context);
			if (conversation === undefined) throw new Error("guests: this chat is closing");
			const personAt = await personWroteAt(conversation, Date.now() - LETTER_LASTS, context);
			const { guest, name, why } = await chord(
				async (ctx: GuestsContext) => (await ctx.get(Hub, {})).answer({ letter: message, text, personAt }, ctx),
				context,
			);
			if (why !== "") return answered({ sent: false, why });
			await conversation.submit(
				{
					type: "write",
					requestId: `letter-answer:${message}`,
					entry: { kind: LetterAnswer.kind, data: { guest, name, text } },
				},
				context,
			);
			return answered({ sent: true, why: "" });
		},
	});
