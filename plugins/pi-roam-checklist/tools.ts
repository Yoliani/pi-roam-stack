// The agents' tools. `set` and `change` go with every request, so every word of them is paid for each time; `read` waits
// behind code mode: after a compaction or a handoff the list is in the prompt (`checklistSection`).

import { arr, described, int, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { type PromptSection, SystemEntry } from "@earendil-works/pi-roam/v1/worker";
import { defineTool, type OpenHarness, shownText } from "@earendil-works/pi-roam/v1/worker/harness";
import { change, isOver, listText, place, progressOf } from "./book.ts";
import { BookDoc } from "./book-doc.ts";
import { CHANGE_TOOL, READ_TOOL, SET_TOOL, STEPS_MAX, StepState, TEXT_MAX } from "./contract.ts";

const said = (text: string) => ({ output: [{ type: "text" as const, text }], structuredOutput: text });
const failed = (text: string) => ({ output: [{ type: "text" as const, text }], isError: true });

export const setTool = defineTool({
	name: SET_TOOL,
	direct: true,
	scope: "main",
	description:
		"Starts the checklist the person follows your work by. Only for work of 3 or more real steps, not for a question or a quick fix. Short steps, each with a result you can check. The first is in progress at once. Answers their ids.",
	parameters: obj({
		steps: arr(str({ min: 1, max: TEXT_MAX }), { min: 1, max: STEPS_MAX }),
		after: opt(described(int({ min: 0 }), "Adds them to the list there after this id. Left out: a new list")),
	}),
	structuredOutputSchema: str(),
	execute: async ({ steps, after }, api, context) => {
		try {
			const { ids, kept, left } = await api.commit(
				async (tx) => place(await tx.doc(BookDoc), steps, after, api.now()),
				context,
			);
			const words = [ids.length === 1 ? `Step ${ids[0]}.` : `Steps ${ids[0]}-${ids.at(-1)}.`];
			if (kept.length > 0)
				words.push(
					`Kept, a person added: ${kept.map(({ id, text }) => `${id} ${JSON.stringify(text)}`).join(", ")}.`,
				);
			if (left !== undefined) words.push(`The list before was put away at ${left.done} of ${left.total}.`);
			return said(words.join(" "));
		} catch (error) {
			if (error instanceof Error && error.message.startsWith("a list holds")) return failed(error.message);
			throw error;
		}
	},
});

export const changeTool = defineTool({
	name: CHANGE_TOOL,
	direct: true,
	scope: "main",
	description:
		"Changes steps of the checklist. Do it as things happen, not all at the end: one call finishes a step and starts the next. done: only what you checked. skipped, blocked: say why in `note`.",
	parameters: obj({
		steps: arr(
			obj({
				id: int(),
				state: opt(StepState),
				note: opt(described(str({ max: TEXT_MAX }), 'A result or reason, such as "212 tests pass"')),
				text: opt(str({ min: 1, max: TEXT_MAX })),
			}),
			{ min: 1, max: STEPS_MAX },
		),
	}),
	structuredOutputSchema: str(),
	execute: async ({ steps }, api, context) => {
		const answer = await api.commit(async (tx) => {
			const book = await tx.doc(BookDoc);
			const refused = change(book, steps);
			if (book.now === null) return undefined;
			const { done, total } = progressOf(book.now);
			return [`${done} of ${total} done.`, ...refused].join(" ");
		}, context);
		return answer === undefined ? failed("There is no checklist.") : said(answer);
	},
});

export const readTool = defineTool({
	name: READ_TOOL,
	scope: "main",
	description: "Reads the checklist: each step's id, state and note.",
	parameters: obj({}),
	structuredOutputSchema: str(),
	replay: "safe",
	execute: async (_args, api, context) => {
		const book = await api.snapshot(BookDoc, context);
		return said(book?.now ? listText(book.now) : "There is no checklist.");
	},
});

/**
 * The list where the agent can't see its own calls any more: in the first request of a context that a compaction or a
 * handoff began, which writes the whole prompt anyway. The text stays as it was then, so nothing is sent again.
 */
export function checklistSection(
	harness: () => OpenHarness | undefined,
	main: () => string | undefined,
): PromptSection {
	const KEY = "checklist";
	return {
		key: KEY,
		render: async ({ conversationId, read, shown }, context) => {
			if (conversationKey(conversationId) !== main()) return undefined;
			const kept = shownText(shown, KEY);
			const list = (await read.snapshot(BookDoc, context))?.now;
			if (list == null) return kept;
			const view = await (await harness()?.durable.conversation(conversationId, context))?.context(context);
			const head = view?.head;
			if (view === undefined || head === undefined) return kept;
			// As Durable decides that the prompt is written whole.
			if (view.entries.some((entry) => SystemEntry.is(entry) && entry.id > head.id)) return kept;
			return isOver(list) ? undefined : `Your checklist when this context began: ${listText(list)}`;
		},
	};
}
