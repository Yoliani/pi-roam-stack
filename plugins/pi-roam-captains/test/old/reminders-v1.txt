// A captain's reminders: each a Durable task asleep until its time, then a message to the captain by "Reminder". The
// sleep is stored, so it holds no process and outlives a restart; the worker is started again when it is due.

import { arr, described, EpochMs, epochOf, int, invalid, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { inputDraft } from "@earendil-works/pi-roam/v1/harness";
import { defineDoc, defineTask, type TaskId } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, type OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { captainsPlugin } from "./plugin.ts";
import { crewTool } from "./texts.ts";

const MINUTE = 60_000;

/** The longest wait: a year. */
const MINUTES_MAX = 525_600;

type Reminder = { readonly note: string; readonly at: number; readonly every: number | null };

/** The conversation's reminders not over yet, by their task's id. */
const RemindersDoc = defineDoc<{ reminders: { [id: string]: { note: string; at: number; every: number | null } } }>({
	kind: captainsPlugin.id("reminders"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ reminders: {} }),
	checkpointWhen: () => true,
});

/** One reminder: asleep until `at`, delivered, and with `every` asleep again. */
export const Remind = defineTask<Reminder, { phase: "wait"; at: number } | { phase: "deliver"; at: number }, null>({
	name: captainsPlugin.id("reminder"),
	version: 1,
	initial: ({ at }) => ({ phase: "wait", at }),
	phases: {
		wait: (task, runtime, context) => {
			const { at } = task.state.checkpoint;
			return runtime.sleepUntil(at, { phase: "deliver", at }, context);
		},
		deliver: async (task, runtime, context) => {
			const { note, every } = task.input;
			const { at } = task.state.checkpoint;
			const conversation = (await runtime.conversation(runtime.conversationId, context))!;
			await runtime.commit(async (tx) => {
				// The times missed while this Pi was off come as one.
				const next = every === null ? undefined : at + every * Math.max(1, Math.ceil((runtime.now() - at) / every));
				const doc = await tx.doc(RemindersDoc, runtime.conversationId);
				if (next === undefined) delete doc.reminders[String(runtime.taskId)];
				else doc.reminders[String(runtime.taskId)] = { note, every, at: next };
				await conversation.admit(tx, {
					...inputDraft({ kind: "plugin", plugin: captainsPlugin.name, name: "Reminder" }, note, []),
					whenBusy: "steer",
					requestId: `reminder:${runtime.taskId}:${at}`,
				});
				return next === undefined
					? { status: "terminal", outcome: { status: "completed", result: null } }
					: { status: "sleeping", until: next, checkpoint: { phase: "deliver", at: next } };
			}, context);
		},
	},
	abort: (_task, runtime, context) =>
		runtime.commit(async (tx) => {
			delete (await tx.doc(RemindersDoc, runtime.conversationId)).reminders[String(runtime.taskId)];
			return { status: "terminal", outcome: { status: "aborted" } };
		}, context),
});

/** The reminders' tools; `harness` is the session's, open while a tool runs. */
export function reminderTools(harness: { readonly value: OpenHarness | undefined }) {
	return [
		defineTool({
			name: crewTool("remind"),
			description:
				"Wakes you with `note` in `minutes`, and with `repeat` every so many minutes after that, also after a restart. " +
				`Answers \`{ reminder }\`, which ${crewTool("forget")} takes.`,
			parameters: obj({
				note: str({ min: 1, max: 4_000 }),
				minutes: int({ min: 1, max: MINUTES_MAX }),
				repeat: opt(described(int({ min: 5, max: MINUTES_MAX }), "Minutes between two; left out: once.")),
			}),
			structuredOutputSchema: obj({ reminder: str(), at: EpochMs }),
			scope: "main",
			execute: async ({ note, minutes, repeat }, api, context) => {
				const at = api.now() + minutes * MINUTE;
				const every = repeat === undefined ? null : repeat * MINUTE;
				const reminder = await api.commit(async (tx) => {
					const task = await tx.createTask(
						Remind,
						{ note, at, every },
						{
							ownership: { kind: "conversation" },
							conversationId: api.conversationId,
							background: true,
						},
					);
					(await tx.doc(RemindersDoc, api.conversationId)).reminders[String(task)] = { note, at, every };
					return String(task);
				}, context);
				return answered({ reminder, at: epochOf(at) });
			},
		}),
		defineTool({
			name: crewTool("reminders"),
			description: "Your reminders still to come: `{ reminders: [{ reminder, note, at, repeat? }] }`.",
			parameters: obj({}),
			structuredOutputSchema: obj({
				reminders: arr(obj({ reminder: str(), note: str(), at: EpochMs, repeat: opt(int()) })),
			}),
			scope: "main",
			replay: "safe",
			execute: async (_args, api, context) => {
				const doc = await api.snapshot(RemindersDoc, api.conversationId, context);
				const reminders = Object.entries(doc?.reminders ?? {}).map(([reminder, { note, at, every }]) => ({
					reminder,
					note,
					at: epochOf(at),
					...(every === null ? {} : { repeat: every / MINUTE }),
				}));
				return answered({ reminders });
			},
		}),
		defineTool({
			name: crewTool("forget"),
			description: `Cancels a reminder (\`reminder\` from ${crewTool("remind")} or ${crewTool("reminders")}).`,
			parameters: obj({ reminder: str({ min: 1, max: 100 }) }),
			structuredOutputSchema: obj({}),
			scope: "main",
			replay: "safe",
			execute: async ({ reminder }, api, context) => {
				// Only a reminder of this conversation: the ids name every task of the session.
				const doc = await api.snapshot(RemindersDoc, api.conversationId, context);
				if (doc?.reminders[reminder] === undefined)
					throw invalid("args", `captains: no reminder ${reminder} is to come`);
				await harness.value!.durable.abortTask(Number(reminder) as TaskId, context);
				return answered({});
			},
		}),
	];
}
