// The lock: in a run in which a guest wrote and nobody whose words direct the captain did, the captain can read and
// answer the guest, and no more. It is judged at each call from the run's own entries, which a restart and a compaction
// leave as they are. It is installed in every chat and for good, so nothing that ends meanwhile, such as the pick, opens
// a run under way. What can't be told is refused.

import { agentTool, CompactionEntry, type Context, type PersonId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { drawnInput, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import {
	CODEMODE_TOOL_NAME,
	type ConversationId,
	chord,
	type EntryId,
	type EntryRecord,
	GenerationTask,
	type HookApi,
	hook,
	LiveDoc,
	type Message,
	ToolTask,
} from "@earendil-works/pi-roam/v1/worker";
import { ANSWER_GUEST, LOCK_UNKNOWN, LOCKED, WITHHELD } from "../agent-text.ts";
import { GuestLetter, Hub } from "../contract.ts";
import { HARNESS_APIS } from "../harness-models.ts";
import type { GuestsContext } from "../plugin.ts";
import { finalAnswer } from "./spoken.ts";

/**
 * What goes through, by name: Pi has no mark for a tool that only reads. A script may run, as each call in it is judged
 * by itself. Left out on purpose though they read: `bash`; the web and MCP servers, as a question there sends text out;
 * and files, which hold keys the captain could put in its answer.
 */
export const READS: readonly string[] = [
	...["list", "find", "transcript", "proof", "decisions", "reminders"].map(
		(verb) => `edgardo__captains__crew__${verb}`,
	),
	agentTool(DocumentKind.name, "read"),
	"pi__context__tools__search",
	"pi__context__tools__read",
	"pi__things__workspace__things",
	"pi__things__workspace__workspaces",
	"pi__docs__tools__list",
	"pi__docs__tools__read",
];
const ALLOWED: ReadonlySet<string> = new Set([...READS, CODEMODE_TOOL_NAME, ANSWER_GUEST]);

const PAGE = 100;
type Reads = Pick<HookApi, "conversationId" | "snapshot" | "entries">;
type Letter = { readonly captain: WorkspaceId; readonly lift: string };
type Run = { readonly first: number; upTo: number; readonly letters: Letter[]; readonly people: Set<PersonId> };

/** The runs under way, as far as they were read: a call reads only what is new. */
const runs = new Map<ConversationId, Run>();

/** What of the run under way in this conversation counts: the guests' messages in it, and who else wrote. */
async function runNow(api: Reads, context: Context): Promise<Run> {
	const { conversationId } = api;
	const first = (await api.snapshot(LiveDoc, conversationId, context))?.run?.first ?? (await startOf(api, context));
	const known = runs.get(conversationId);
	const run = known?.first === first ? known : { first, upTo: first - 1, letters: [], people: new Set<PersonId>() };
	runs.set(conversationId, run);
	let cursor: Parameters<HookApi["entries"]>[2];
	const from = { minEntryId: (run.upTo + 1) as EntryId, order: "ascending" } as const;
	do {
		const { items, next } = await api.entries(from, PAGE, cursor, context);
		for (const entry of items) {
			if (entry.id <= run.upTo) continue;
			if (GuestLetter.is(entry)) run.letters.push(letterOf(entry));
			else {
				const author = inputAuthor(entry);
				if (author?.kind === "person") run.people.add(author.person);
			}
			run.upTo = entry.id;
		}
		cursor = next;
	} while (cursor !== undefined);
	return run;
}

function letterOf(entry: EntryRecord): Letter {
	// Cast: only this plugin writes its entries.
	const data = drawnInput(entry)?.data as Letter | undefined;
	return { captain: data?.captain ?? ("" as WorkspaceId), lift: data?.lift ?? "" };
}

/** Where a run began that doesn't say: after the last answer that ended one. */
async function startOf(api: Reads, context: Context): Promise<number> {
	let cursor: Parameters<HookApi["entries"]>[2];
	let first = 1;
	do {
		const { items, next } = await api.entries({ order: "descending" }, PAGE, cursor, context);
		for (const entry of items) {
			if (finalAnswer(entry) !== "" && !CompactionEntry.is(entry)) return first;
			first = entry.id;
		}
		cursor = next;
	} while (cursor !== undefined);
	return first;
}

/** Why a call that does something is refused in the run under way; `undefined`: it isn't locked. */
async function lockedBy(api: Reads, context: Context): Promise<string | undefined> {
	const { letters, people } = await runNow(api, context);
	const [letter] = letters;
	if (letter === undefined) return undefined;
	const lifts = letters.map(({ lift }) => lift);
	if (people.size === 0 && lifts.includes("")) return LOCKED;
	try {
		const asked = { captain: letter.captain, lifts, people: [...people] };
		const isOpen = await chord(async (ctx: GuestsContext) => (await ctx.get(Hub, {})).isOpen(asked, ctx), context);
		return isOpen ? undefined : LOCKED;
	} catch (error) {
		if (context.abortSignal?.aborted) throw error;
		return LOCK_UNKNOWN;
	}
}

/** What a request says without the guests' messages in it. */
const withoutLetters = (messages: readonly Message[]): Message[] =>
	messages.map((message) => {
		if (message.role !== "user" || !JSON.stringify(message.content).includes(`: ${ANSWER_GUEST}({ message: `))
			return message;
		return { ...message, content: [{ type: "text", text: WITHHELD }] };
	});

export const lockHooks = () => [
	hook(ToolTask, {
		beforeTool: async ({ name }, api, context) => {
			if (ALLOWED.has(name)) return undefined;
			const block = await lockedBy(api, context);
			return block === undefined ? undefined : { block };
		},
	}),
	hook(GenerationTask, {
		// The chat's model may have changed to a harness while the message waited, or in the middle of its run.
		beforeRequest: async ({ messages }, api, context) => {
			const ref = (await api.agent(context)).model;
			const model = ref === undefined ? undefined : api.models.getModel(ref.provider, ref.modelId);
			if (model === undefined || !HARNESS_APIS.has(model.api)) return undefined;
			// A hook that throws is passed over: not to be told, the message is held back.
			const locked = await lockedBy(api, context).catch(() => LOCK_UNKNOWN);
			return locked === undefined ? undefined : { messages: withoutLetters(messages) };
		},
	}),
];
