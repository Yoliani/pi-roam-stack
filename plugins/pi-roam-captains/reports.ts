// A crew session's reports, on its worker. When a run of its main conversation answers, Durable creates `Report` in
// the run's own last step, which hands over to `Delivery`, a background task of the conversation: the run is over at
// once, and the report still arrives after a restart, or once the server is back. A run that failed or was stopped
// has no such step in Durable (`onRunEnd` only observes): its delivery is stored right after its end.

import { AssistantEntry, type Context, type JsonValue, reportError } from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConversationId,
	chord,
	defineTask,
	GenerationTask,
	hook,
	hookTask,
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

/** Delivers one report, trying again while the server can't take it. */
export const Delivery = defineTask<News, { phase: "send"; tries: number }, null>({
	name: captainsPlugin.id("delivery"),
	version: 1,
	initial: () => ({ phase: "send", tries: 0 }),
	phases: {
		send: async (task, runtime, context) => {
			const { tries } = task.state.checkpoint;
			try {
				await send(task.input, context);
			} catch (error) {
				// The worker is closing: the next one runs this phase again.
				if (context.abortSignal?.aborted === true) throw error;
				const wait = RETRIES[tries];
				if (wait !== undefined)
					return runtime.sleepUntil(runtime.now() + wait, { phase: "send", tries: tries + 1 }, context);
				reportError("captains: a crew session's report was not delivered", error, context);
			}
			return runtime.commit(() => DONE, context);
		},
	},
	abort: (_task, runtime, context) => runtime.commit(() => ABORTED, context),
});

/** A delivery's place: conversation `conversationId`'s, which neither waits for it nor stops it. */
const deliveryOf = (conversationId: ConversationId) =>
	({ ownership: { kind: "conversation" }, conversationId, background: true }) as const;

/** Hands an answered run's report over to `Delivery`, in one commit. */
export const Report = defineTask<News, { phase: "hand" }, null>({
	name: captainsPlugin.id("report"),
	version: 1,
	initial: () => ({ phase: "hand" }),
	phases: {
		hand: (task, runtime, context) =>
			runtime.commit(async (tx) => {
				await tx.createTask(Delivery, task.input, deliveryOf(runtime.conversationId));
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
				if (end.kind !== "unanswered" || conversationKey(api.conversationId) !== main()) return;
				const stopped = end.reason === "aborted";
				const text = stopped
					? "It was stopped."
					: `${end.reason}${end.detail === undefined ? "" : `: ${end.detail}`}`;
				const news = {
					crew,
					run: `end-${end.taskId}`,
					outcome: stopped ? "stopped" : "failed",
					text: cut(text),
				} as const;
				await harness.value?.durable.commit(
					(tx) => tx.createTask(Delivery, news, deliveryOf(api.conversationId)),
					context,
				);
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
