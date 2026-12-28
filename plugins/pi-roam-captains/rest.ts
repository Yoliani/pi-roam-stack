// A captain's fresh start once it is quiet. After each of its runs a Durable task sleeps as long as its settings say. If
// nothing was said since and nothing of its is at work or waits (the server says so), it gets one turn to bring its Plan
// and Decisions up to date and to leave itself a note, and its context starts anew from that. In that turn it can do
// nothing else: its own worker lets only a few tools through, and the server refuses to direct the crew.
//
// Whatever comes in that turn comes first. It is an input of the same run or the next one, and from then on the turn is
// an ordinary one. The context starts anew only in a commit that sees that nothing came.

import {
	agentTool,
	CompactionEntry,
	type Context,
	isChordError,
	obj,
	ResetEntry,
	reportError,
	str,
} from "@earendil-works/pi-roam/v1";
import { conversationKey, inputDraft } from "@earendil-works/pi-roam/v1/harness";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import {
	CODEMODE_TOOL_NAME,
	chord,
	defineDoc,
	defineTask,
	type EntryId,
	type EntryRecord,
	GenerationTask,
	type HookApi,
	hook,
	hookTask,
	InboxDoc,
	LiveDoc,
	type RunSummary,
	ToolTask,
} from "@earendil-works/pi-roam/v1/worker";
import { defineTool, getThingWith, type OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { type CrewId, CrewKind } from "./contract.ts";
import { CAPTAINS, captainsPlugin } from "./plugin.ts";
import { asks, lineOf } from "./spoken.ts";
import { crewTool, freshText, quietText } from "./texts.ts";
import { QuietTurn } from "./turns.ts";

/** The tool that ends it. */
export const RESTED = "rested";

/** A context smaller than this, in tokens, is not worth a turn: most of it is the prompt, which stays. */
const LITTLE = 30_000;

/** How long until the next look when the server couldn't be asked, in ms. */
const AGAIN = 10 * 60_000;

/** How many entries a look reads, and how far back the last exchange is looked for. */
const LOOK = 200;

/** How many of its own open questions it takes along beside its last answer, and how much of each text. */
const QUESTIONS = 4;
const QUOTE = 4_000;

const DONE = { status: "terminal", outcome: { status: "completed", result: null } } as const;
const ABORTED = { status: "terminal", outcome: { status: "aborted" } } as const;

/** Whether `entry` tells the captain something: a message, a report, a reminder, an answer to a request. */
const isInput = (entry: EntryRecord) =>
	!QuietTurn.is(entry) && !CompactionEntry.is(entry) && entry.model?.[0]?.role === "user";

/** The end of the captain's newest run: its last entry and when; `waiting`: a task sleeps until it was quiet enough. */
const RestDoc = defineDoc<{ last: number; at: number; waiting: boolean }>({
	kind: captainsPlugin.id("rest"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ last: 0, at: 0, waiting: false }),
	checkpointWhen: () => true,
});

/** Sleeps until the captain of `crew` was quiet for long enough, then gives it its turn. One at most in a chat. */
export const Quiet = defineTask<{ readonly crew: CrewId }, { phase: "look" }, null>({
	name: captainsPlugin.id("quiet"),
	version: 1,
	initial: () => ({ phase: "look" }),
	phases: {
		look: async (task, runtime, context) => {
			const { crew } = task.input;
			const { conversationId } = runtime;
			const over = () =>
				runtime.commit(async (tx) => {
					(await tx.doc(RestDoc, conversationId)).waiting = false;
					return DONE;
				}, context);
			const again = (time: number) => runtime.sleepUntil(time, { phase: "look" }, context);
			let now: { readonly after: number; readonly quiet: boolean };
			try {
				now = await chord(
					async (ctx) => (await getThingWith(CrewKind, crew, "work", ctx)).mayRest({}, ctx),
					context,
				);
			} catch (error) {
				if (context.abortSignal?.aborted === true) throw error;
				// No captain's chat any more, or archived.
				if (isChordError(error, "forbidden") || isChordError(error, "gone")) return over();
				return again(runtime.now() + AGAIN);
			}
			if (now.after === 0) return over();
			const { last, at } = (await runtime.snapshot(RestDoc, conversationId, context))!;
			if (runtime.now() < at + now.after) return again(at + now.after);
			if (!now.quiet) return again(runtime.now() + now.after);
			const conversation = (await runtime.conversation(conversationId, context))!;
			return runtime.commit(async (tx) => {
				const doc = await tx.doc(RestDoc, conversationId);
				const from = { conversationId, minEntryId: (last + 1) as EntryId, order: "ascending" } as const;
				const since = (await tx.scanEntries(from, LOOK)).items;
				const live = await tx.doc(LiveDoc, conversationId);
				const queued = (await tx.doc(InboxDoc, conversationId)).items.length > 0;
				doc.waiting = false;
				// Somebody came first: the end of that run counts anew.
				if (doc.last !== last || live.run !== undefined || queued || since.some(isInput)) return DONE;
				const { content } = inputDraft({ ...CAPTAINS, name: "Quiet time" }, quietText(), []);
				await conversation.admit(tx, {
					type: "input",
					content,
					// Without an author of its own, so that people see one line.
					entry: { kind: QuietTurn.kind, data: {} },
					requestId: `quiet:${last}`,
				});
				return DONE;
			}, context);
		},
	},
	abort: (_task, runtime, context) =>
		runtime.commit(async (tx) => {
			(await tx.doc(RestDoc, runtime.conversationId)).waiting = false;
			return ABORTED;
		}, context),
});

/** Starts the context anew from `text` after a quiet turn that began with entry `first`, unless something came. */
export const Fresh = defineTask<{ readonly text: string; readonly last: EntryId }, { phase: "start" }, null>({
	name: captainsPlugin.id("fresh"),
	version: 1,
	initial: () => ({ phase: "start" }),
	phases: {
		start: (task, runtime, context) =>
			runtime.commit(async (tx) => {
				const { text, last } = task.input;
				const { conversationId } = runtime;
				const live = await tx.doc(LiveDoc, conversationId);
				const queued = (await tx.doc(InboxDoc, conversationId)).items.length > 0;
				if (queued || live.compactions !== undefined || (await tx.latestEntryId(conversationId)) !== last)
					return DONE;
				await tx.appendEntry(ResetEntry, conversationId, {
					head: "self",
					model: [{ role: "user", content: text, timestamp: runtime.now() }],
				});
				return DONE;
			}, context),
	},
	abort: (_task, runtime, context) => runtime.commit(() => ABORTED, context),
});

type Reads = Pick<HookApi, "conversationId" | "snapshot" | "entries">;

/** Whether the run under way is a quiet turn in which nothing came yet. */
async function isQuietTurn(api: Reads, context: Context): Promise<boolean> {
	const first = (await api.snapshot(LiveDoc, api.conversationId, context))?.run?.first;
	return first !== undefined && isQuiet(await entriesFrom(first, api, context));
}

/** Whether `entries`, a run's, are a quiet turn's in which nothing came. */
const isQuiet = (entries: readonly EntryRecord[]) => entries.some(QuietTurn.is) && !entries.some(isInput);

/** A run's entries from `first` on: all of a quiet turn's, for any other only as many as tell that it is none. */
async function entriesFrom(first: EntryId, api: Pick<HookApi, "entries">, context: Context): Promise<EntryRecord[]> {
	const from = { minEntryId: first, order: "ascending" } as const;
	const start = (await api.entries(from, 5, undefined, context)).items;
	return start.some(QuietTurn.is) ? runFrom(first, api, context) : [...start];
}

/** All entries of the run that began with `first`: what came late in a long one counts as what came early. */
export async function runFrom(
	first: EntryId,
	api: Pick<HookApi, "entries">,
	context: Context,
	page = LOOK,
): Promise<EntryRecord[]> {
	const found: EntryRecord[] = [];
	let cursor: Parameters<HookApi["entries"]>[2];
	do {
		const { items, next } = await api.entries({ minEntryId: first, order: "ascending" }, page, cursor, context);
		found.push(...items);
		cursor = next;
	} while (cursor !== undefined);
	return found;
}

/** What the captain's own agent may call in a quiet turn: to read, its Plan, and what was decided. */
const ALLOWED: ReadonlySet<string> = new Set([
	RESTED,
	CODEMODE_TOOL_NAME,
	...["decide", "decisions", "list", "read", "transcript", "proof", "find", "reminders"].map(crewTool),
	agentTool(DocumentKind.name, "read"),
	"pi__context__tools__search",
	"pi__context__tools__read",
]);
const PLAN: ReadonlySet<string> = new Set(["edit", "write"].map((verb) => agentTool(DocumentKind.name, verb)));

/** What the hooks need of the captain at this moment. */
type Now = {
	readonly crew: CrewId;
	readonly main: () => string | undefined;
	readonly harness: { readonly value: OpenHarness | undefined };
	/** Whether it starts fresh at all, and whether the server knows of a quiet turn. */
	readonly isOn: () => boolean;
	readonly resting: () => boolean;
	readonly plan: () => string | undefined;
};

/** The hooks of the captain's chat: what a quiet turn may do, and what follows each run. */
export function restHooks({ crew, main, harness, isOn, resting, plan }: Now) {
	/** Whether this is a quiet turn; the server is told when that changed, also after a stop in the middle. */
	const settle = async (api: Reads, context: Context): Promise<boolean> => {
		if (conversationKey(api.conversationId) !== main()) return false;
		const quiet = await isQuietTurn(api, context);
		if (quiet !== resting())
			await chord(
				async (ctx) => (await getThingWith(CrewKind, crew, "work", ctx)).rest({ on: quiet }, ctx),
				context,
			).catch((error) => {
				if (context.abortSignal?.aborted === true) throw error;
				reportError("captains: a quiet turn's begin or end did not reach the server", error, context);
			});
		return quiet;
	};
	return [
		hook(GenerationTask, {
			beforeRequest: async (_request, api, context) => {
				await settle(api, context);
				return undefined;
			},
			afterRun: async (run, api, context) => {
				if (conversationKey(api.conversationId) !== main()) return undefined;
				const message = (await api.entry(run.answer, context))?.model?.[0];
				if (message?.role !== "assistant") return undefined;
				if (isQuiet(await entriesFrom(run.first, api, context))) {
					const note = noteIn(message.content);
					// Without a note there is nothing to go on from: it keeps its context.
					if (note === "") return undefined;
					return { tasks: [hookTask(Fresh, { text: await freshOf(note, run, api, context), last: run.last })] };
				}
				const { input, output, cacheRead, cacheWrite } = message.usage;
				const size = input + output + cacheRead + cacheWrite;
				// 0: its provider counts none.
				if (!isOn() || (size > 0 && size < LITTLE)) return undefined;
				const { conversationId } = api;
				await harness.value?.durable.commit(async (tx) => {
					const doc = await tx.doc(RestDoc, conversationId);
					const isWaiting = doc.waiting;
					Object.assign(doc, { last: run.last, at: api.now(), waiting: true });
					if (!isWaiting)
						await tx.createTask(
							Quiet,
							{ crew },
							{ ownership: { kind: "conversation" }, conversationId, background: true },
						);
				}, context);
				return undefined;
			},
		}),
		hook(ToolTask, {
			beforeTool: async ({ name, arguments: args }, api, context) => {
				if (!(await settle(api, context))) return undefined;
				if (ALLOWED.has(name) || (PLAN.has(name) && args.document === plan())) return undefined;
				return {
					block:
						"captains: this is your quiet turn: you can read, bring your Plan up to date and write down what was " +
						`decided, nothing else. Note what is to be done, and end with ${RESTED}.`,
				};
			},
		}),
	];
}

/** The tool that ends a quiet turn with the note the next context starts from; `harness` is open while it runs. */
export const restedTool = (harness: { readonly value: OpenHarness | undefined }) =>
	defineTool({
		name: RESTED,
		direct: true,
		callers: ["model"],
		scope: "main",
		description: "Ends your quiet turn, only when you were given one. Call it alone, last.",
		parameters: obj({ note: str({ min: 1, max: 12_000 }) }),
		replay: "safe",
		execute: async (_args, api, context) => {
			const conversation = await harness.value?.durable.conversation(api.conversationId, context);
			const reads: Reads = {
				conversationId: api.conversationId,
				snapshot: api.snapshot.bind(api),
				entries: async (query, limit, cursor, context) => conversation!.entries(query, limit, cursor, context),
			};
			const quiet = await isQuietTurn(reads, context);
			const text = quiet
				? "Noted. If you still read this, call it once more, alone."
				: "This is no quiet turn, or something came meanwhile: that comes first. Your context stays as it is.";
			return { output: [{ type: "text", text }], ...(quiet ? { control: { terminate: true } } : {}) };
		},
	});

type Content = Extract<NonNullable<EntryRecord["model"]>[number], { role: "assistant" }>["content"];

/** The note in the captain's last message: what it gave the tool, or else its words. */
function noteIn(content: Content): string {
	for (const part of content)
		if (part.type === "toolCall" && part.name === RESTED) return String(part.arguments.note ?? "").trim();
	return content
		.map((part) => (part.type === "text" ? part.text : ""))
		.join("")
		.trim();
}

/** What the next context starts with: the note, and word for word what was said last and what it still asked. */
async function freshOf(note: string, run: RunSummary, api: HookApi, context: Context): Promise<string> {
	const before = { maxEntryId: (run.first - 1) as EntryId, order: "descending" } as const;
	const { items } = await api.entries(before, LOOK, undefined, context);
	let person: { readonly name: string; readonly text: string } | undefined;
	const answers: string[] = [];
	for (const entry of items) {
		const line = lineOf(entry);
		if (line === undefined) continue;
		if (line.from === "person" && entry.model !== undefined) {
			person = { name: line.name ?? "", text: line.text.slice(0, QUOTE) };
			break;
		}
		if (line.from !== "agent" || line.isStep === true) continue;
		if (answers.length === 0 || (asks(line.text) && answers.length <= QUESTIONS))
			answers.unshift(line.text.slice(-QUOTE));
	}
	return freshText({ note, person, answers });
}
