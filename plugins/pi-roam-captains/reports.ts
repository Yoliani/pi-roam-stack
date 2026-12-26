// A crew session's reports, on its worker. When a run of its main conversation answers, Durable creates `Report` in
// the run's own last step, which puts the report in the conversation's outbox and hands over to `Delivery`, a
// background task: the run is over at once, and the report still arrives after a restart, or once the server is back.
// Deliveries take the oldest report first, so one that is tried again is not overtaken by the next run's. A run that
// failed or was stopped has no such step in Durable (`onRunEnd` only observes): its report is stored right after its
// end.

import { AssistantEntry, type Context, type JsonValue, reportError } from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConversationId,
	chord,
	defineDoc,
	defineTask,
	GenerationTask,
	hook,
	hookTask,
	type Tx,
} from "@earendil-works/pi-roam/v1/worker";
import { getThingWith, type OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { type CrewId, CrewKind, type Outcome } from "./contract.ts";
import { captainsPlugin } from "./plugin.ts";

/** One report: the crew thing it goes through, the run it is about, how that ended and its words. */
type News = { readonly crew: CrewId; readonly run: string; readonly outcome: Outcome; readonly text: string };

/** The longest report sent; the captain reads the rest in the session. */
const TEXT_MAX = 20_000;

/** How long a delivery waits before each next try, in ms; after the last it gives up. */
const RETRIES = [2_000, 15_000, 60_000, 300_000, 1_800_000, 7_200_000];

const send = (news: News, context: Context) =>
	chord(async (ctx) => {
		const { crew, ...report } = news;
		await (await getThingWith(CrewKind, crew, "work", ctx)).report(report, ctx);
	}, context);

/** The conversation's reports not delivered yet, the oldest first. */
const Outbox = defineDoc<{ news: News[] }>({
	kind: captainsPlugin.id("outbox"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ news: [] }),
	checkpointWhen: () => true,
});

/** A delivery to crew thing `crew`: of the outbox's reports for it, or of the one version 1 stored in the task itself. */
type Due = { readonly crew: CrewId; readonly own: News | null };

/** Delivers the reports in the outbox, the oldest first, trying again while the server can't take it. */
export const Delivery = defineTask<Due, { phase: "send"; tries: number }, null>({
	name: captainsPlugin.id("delivery"),
	version: 2,
	// Casts: version 1 wrote both, with the same phases.
	migrate: (input, checkpoint) => {
		const own = input as unknown as News;
		return { input: { crew: own.crew, own }, checkpoint: checkpoint as { phase: "send"; tries: number } };
	},
	initial: () => ({ phase: "send", tries: 0 }),
	phases: {
		send: async (task, runtime, context) => {
			const { crew, own } = task.input;
			const { tries } = task.state.checkpoint;
			const outbox = await runtime.snapshot(Outbox, runtime.conversationId, context);
			const news = own ?? outbox?.news.find((each) => each.crew === crew);
			// Another run's delivery took it along.
			if (news === undefined) return runtime.commit(() => DONE, context);
			let gaveUp = false;
			try {
				await send(news, context);
			} catch (error) {
				// The worker is closing: the next one runs this phase again.
				if (context.abortSignal?.aborted === true) throw error;
				const wait = RETRIES[tries];
				if (wait !== undefined)
					return runtime.sleepUntil(runtime.now() + wait, { phase: "send", tries: tries + 1 }, context);
				reportError("captains: a crew session's report was not delivered", error, context);
				gaveUp = true;
			}
			return runtime.commit(async (tx) => {
				if (own !== null) return DONE;
				const doc = await tx.doc(Outbox, runtime.conversationId);
				doc.news = doc.news.filter((each) => each.crew !== crew || each.run !== news.run);
				// Each report has a delivery of its own: after giving one up, the others try theirs.
				if (gaveUp || !doc.news.some((each) => each.crew === crew)) return DONE;
				return { status: "sleeping", until: runtime.now(), checkpoint: { phase: "send", tries: 0 } };
			}, context);
		},
	},
	abort: (_task, runtime, context) => runtime.commit(() => ABORTED, context),
});

/** A delivery's place: conversation `conversationId`'s, which neither waits for it nor stops it. */
const deliveryOf = (conversationId: ConversationId) =>
	({ ownership: { kind: "conversation" }, conversationId, background: true }) as const;

/** Puts `news` in conversation `conversationId`'s outbox and hands it over to a `Delivery`, in the caller's commit. */
async function post(tx: Tx, news: News, conversationId: ConversationId): Promise<void> {
	const doc = await tx.doc(Outbox, conversationId);
	if (!doc.news.some(({ crew, run }) => crew === news.crew && run === news.run)) doc.news.push(news);
	await tx.createTask(Delivery, { crew: news.crew, own: null }, deliveryOf(conversationId));
}

/** Hands an answered run's report over to `Delivery`, in one commit. */
export const Report = defineTask<News, { phase: "hand" }, null>({
	name: captainsPlugin.id("report"),
	version: 1,
	initial: () => ({ phase: "hand" }),
	phases: {
		hand: (task, runtime, context) =>
			runtime.commit(async (tx) => {
				await post(tx, task.input, runtime.conversationId);
				return DONE;
			}, context),
	},
	abort: (_task, runtime, context) => runtime.commit(() => ABORTED, context),
});

const DONE = { status: "terminal", outcome: { status: "completed", result: null } } as const;
const ABORTED = { status: "terminal", outcome: { status: "aborted" } } as const;

/** The session's harness, open while a run ends. */
type OpenNow = { readonly value: OpenHarness | undefined };

/** The hooks of a crew session whose crew thing is `crew`; `main` is its main conversation now. */
export function reportHooks(crew: CrewId, main: () => ConversationKey | undefined, harness: OpenNow) {
	return [
		hook(GenerationTask, {
			afterRun: async (run, api, context) => {
				// A subagent's run is its own session's matter.
				if (conversationKey(api.conversationId) !== main()) return undefined;
				const message = (await api.entry(AssistantEntry, run.answer, context))?.model?.[0];
				const news = { crew, run: String(run.answer), outcome: "answered" as const, text: textOf(message) };
				return { tasks: [hookTask(Report, news)] };
			},
			onRunEnd: async (end, api, context) => {
				if (conversationKey(api.conversationId) !== main()) return;
				let news: News;
				if (end.kind === "unanswered") {
					const stopped = end.reason === "aborted";
					const text = stopped
						? "It was stopped."
						: `${end.reason}${end.detail === undefined ? "" : `: ${end.detail}`}`;
					const outcome = stopped ? "stopped" : "failed";
					news = { crew, run: `end-${end.taskId}`, outcome, text: cut(text) };
				} else {
					// Answered, but cut off before `Report` surely handed over: told again, the server takes it once.
					if (end.cut === undefined) return;
					const message = (await api.entry(AssistantEntry, end.answer, context))?.model?.[0];
					news = { crew, run: String(end.answer), outcome: "answered", text: textOf(message) };
				}
				await harness.value?.durable.commit((tx) => post(tx, news, api.conversationId), context);
			},
		}),
	];
}

/** An answer's words. */
function textOf(message: { readonly role: string; readonly content?: unknown } | undefined): string {
	const parts = Array.isArray(message?.content) ? (message.content as JsonValue[]) : [];
	const text = parts
		.map((part) =>
			typeof part === "object" && part !== null && "text" in part && part.type === "text" ? String(part.text) : "",
		)
		.join("");
	return text.trim() === "" ? "It left no closing message." : cut(text);
}

const cut = (text: string) =>
	text.length <= TEXT_MAX ? text : `${text.slice(0, TEXT_MAX)}\n[Cut here: read the rest in the session.]`;
