// A captain's reminders: each a Durable task asleep until its time, then a message to the captain by "Reminder". The
// sleep is stored, so it holds no process and outlives a restart; the worker is started again when it is due.

import { arr, described, EpochMs, epochOf, int, invalid, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { inputDraft } from "@earendil-works/pi-roam/v1/harness";
import { defineDoc, defineTask, type TaskId } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, type OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { captainsPlugin } from "./plugin.ts";
import { Days, nextTime, type Schedule, Time, whenOf, Zone } from "./schedule.ts";
import { crewTool } from "./texts.ts";

const MINUTE = 60_000;

/** The longest wait: a year. */
const MINUTES_MAX = 525_600;

/** One reminder: `at` its next time; again every `every` ms, or as its `schedule` with days says, or never. */
type Reminder = { note: string; at: number; every: number | null; schedule: Schedule | null };

/** A reminder as version 1 stored it: it knew no schedule. */
type ReminderV1 = Omit<Reminder, "schedule">;

/** `old` as this version stores it. */
const withSchedule = (old: ReminderV1): Reminder => ({ ...old, schedule: null });

/** The conversation's reminders not over yet, by their task's id. */
const RemindersDoc = defineDoc<{ reminders: { [id: string]: Reminder } }>({
	kind: captainsPlugin.id("reminders"),
	version: 2,
	// Cast: version 1 wrote it.
	migrate: (old) => ({
		reminders: Object.fromEntries(
			Object.entries((old as { reminders: Record<string, ReminderV1> }).reminders).map(([id, reminder]) => [
				id,
				withSchedule(reminder),
			]),
		),
	}),
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ reminders: {} }),
	checkpointWhen: () => true,
});

/** Where a reminder's task stands: asleep until `at`, or delivering the one due then. */
type Phase = { phase: "wait"; at: number } | { phase: "deliver"; at: number };

/** When the reminder due at `at` comes again, if it does; the times missed while this Pi was off come as one. */
function againAt({ every, schedule }: Reminder, at: number, now: number): number | undefined {
	if (every !== null) return at + every * Math.max(1, Math.ceil((now - at) / every));
	return schedule === null || schedule.days === null ? undefined : nextTime(schedule, Math.max(at, now));
}

/** One reminder: asleep until `at`, delivered, and asleep again when it comes again. */
export const Remind = defineTask<Reminder, Phase, null>({
	name: captainsPlugin.id("reminder"),
	version: 2,
	// Casts: version 1 wrote both, with the same phases.
	migrate: (input, checkpoint) => ({
		input: withSchedule(input as unknown as ReminderV1),
		checkpoint: checkpoint as Phase,
	}),
	initial: ({ at }) => ({ phase: "wait", at }),
	phases: {
		wait: (task, runtime, context) => {
			const { at } = task.state.checkpoint;
			return runtime.sleepUntil(at, { phase: "deliver", at }, context);
		},
		deliver: async (task, runtime, context) => {
			const { note } = task.input;
			const { at } = task.state.checkpoint;
			const conversation = (await runtime.conversation(runtime.conversationId, context))!;
			await runtime.commit(async (tx) => {
				const next = againAt(task.input, at, runtime.now());
				const doc = await tx.doc(RemindersDoc, runtime.conversationId);
				if (next === undefined) delete doc.reminders[String(runtime.taskId)];
				else doc.reminders[String(runtime.taskId)] = { ...task.input, at: next };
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
				"Wakes you with `note`, also after a restart. Give either `minutes` from now, with `repeat` for every so many " +
				"minutes after that; or `time`, for once at the next such time, with `days` for that time on each of those " +
				"weekdays (it keeps its local hour when the clocks change). Every weekday at nine: `{ note, time: " +
				'"09:00", days: ["mon", "tue", "wed", "thu", "fri"], timezone: "Europe/Madrid" }`. ' +
				`Answers \`{ reminder, at, timezone? }\`: ${crewTool("forget")} takes \`reminder\`; \`at\` is when it comes first.`,
			parameters: obj({
				note: str({ min: 1, max: 4_000 }),
				minutes: opt(described(int({ min: 1, max: MINUTES_MAX }), "Minutes from now; not with `time`.")),
				repeat: opt(
					described(int({ min: 5, max: MINUTES_MAX }), "With `minutes`: minutes between two; left out: once."),
				),
				time: opt(described(Time, 'A time of day, 24 hours: "09:00".')),
				days: opt(described(Days, "With `time`: the weekdays it comes on, every week; left out: once.")),
				timezone: opt(
					described(
						Zone,
						"With `time`: the person's time zone by its IANA name; left out: this Pi's, as answered.",
					),
				),
			}),
			structuredOutputSchema: obj({ reminder: str(), at: EpochMs, timezone: opt(Zone) }),
			scope: "main",
			execute: async ({ note, ...asked }, api, context) => {
				const input: Reminder = { note, ...whenOf(asked, api.now()) };
				const reminder = await api.commit(async (tx) => {
					const task = await tx.createTask(Remind, input, {
						ownership: { kind: "conversation" },
						conversationId: api.conversationId,
						background: true,
					});
					(await tx.doc(RemindersDoc, api.conversationId)).reminders[String(task)] = input;
					return String(task);
				}, context);
				const { at, schedule } = input;
				return answered({
					reminder,
					at: epochOf(at),
					...(schedule === null ? {} : { timezone: schedule.timezone }),
				});
			},
		}),
		defineTool({
			name: crewTool("reminders"),
			description:
				"Your reminders still to come: `{ reminders: [{ reminder, note, at, repeat?, time?, days?, timezone? }] }`, " +
				"`at` the next time.",
			parameters: obj({}),
			structuredOutputSchema: obj({
				reminders: arr(
					obj({
						reminder: str(),
						note: str(),
						at: EpochMs,
						repeat: opt(int()),
						time: opt(Time),
						days: opt(Days),
						timezone: opt(Zone),
					}),
				),
			}),
			scope: "main",
			replay: "safe",
			execute: async (_args, api, context) => {
				const doc = await api.snapshot(RemindersDoc, api.conversationId, context);
				const reminders = Object.entries(doc?.reminders ?? {}).map(([reminder, { note, at, every, schedule }]) => ({
					reminder,
					note,
					at: epochOf(at),
					...(every === null ? {} : { repeat: every / MINUTE }),
					...(schedule === null ? {} : { time: schedule.time, timezone: schedule.timezone }),
					...(schedule === null || schedule.days === null ? {} : { days: schedule.days }),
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
