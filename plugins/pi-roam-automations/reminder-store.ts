// The reminders, one store per Pi. Whether one is due is never stored: it is, once its time has passed, so one missed
// while Pi was off is due as soon as Pi is back, and stays so until its person says otherwise. That also makes one of all
// the times a repeating one would have come meanwhile. The timer here only tells the pages that a time has come.

import {
	and,
	arr,
	bool,
	EpochMs,
	epochNow,
	epochOf,
	eq,
	type FacetHost,
	gt,
	int,
	invalid,
	json,
	lte,
	method,
	obj,
	opt,
	PersonId,
	type PiRoamPrincipal,
	query,
	reportError,
	SessionId,
	type Static,
	str,
	type Tx,
	union,
	untilAborted,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { automationsPlugin } from "./plugin.ts";
import { lineOf, REMINDERS_MAX, type ReminderId } from "./reminder.ts";
import { checkWhen, firstTime, momentOf, nextTime, type ReminderWhen, StoredTimedWhen } from "./when.ts";

const Id = str<ReminderId>();

const REMINDER = {
	reminder: Id,
	person: PersonId,
	/** The session it was set from; `""`: its person wrote it on the page. */
	session: SessionId,
	/** Whether it still is as that session's agent set it: only then may the agent read and remove it. */
	agents: bool(),
	text: str(),
	when: StoredTimedWhen,
	/** When it shows; put off, later than `dueAt`, when what it stands for came first. */
	at: EpochMs,
	dueAt: EpochMs,
	/** The request it was approved in; `""`: none. */
	request: str(),
	madeAt: EpochMs,
};

const Reminders = automationsPlugin.table("reminders", {
	version: 1,
	columns: { ...REMINDER, when: json(StoredTimedWhen, { version: 1 }) },
	key: ["reminder"],
	indexes: {
		by_time: ["at", "reminder"],
		by_person: ["person", "at", "reminder"],
		by_session: ["session", "at", "reminder"],
		by_request: ["request", "at", "reminder"],
	},
});

export const ReminderRecord = obj(REMINDER);
export type ReminderRecord = Static<typeof ReminderRecord>;

/** Reminder `reminder` of `person`, as it was when they pressed. */
const Shown = { person: PersonId, reminder: Id, at: EpochMs, now: EpochMs };

export const ReminderStore = automationsPlugin.local("reminder-store", {
	version: 1,
	params: {},
	members: {
		revision: int(),
		/** The earliest first. */
		ofPerson: method(obj({ person: PersonId }), arr(ReminderRecord)),
		/** Those the agents of `session` set and nobody changed since. */
		ofAgents: method(obj({ session: SessionId }), arr(ReminderRecord)),
		add: method(
			obj({
				person: PersonId,
				session: SessionId,
				text: str(),
				when: StoredTimedWhen,
				request: str(),
				now: EpochMs,
			}),
			ReminderRecord,
		),
		change: method(
			obj({ person: PersonId, reminder: Id, text: opt(str()), when: opt(StoredTimedWhen), now: EpochMs }),
		),
		done: method(obj(Shown)),
		/** Has it come again at `until`, or when it would come anyway, if that is sooner. */
		snooze: method(obj({ ...Shown, until: EpochMs })),
		/** Removes one of `person`'s, or one the agents of `session` may. */
		remove: method(obj({ reminder: Id, by: union([obj({ person: PersonId }), obj({ session: SessionId })]) })),
		/** Tells what came due, as the timer does. */
		look: method(obj({})),
		forgetPersons: method(obj({ persons: arr(PersonId) })),
	},
});

/** More than a person can have. */
const PAGE = REMINDERS_MAX * 2;

/** The longest the timer waits, in ms: it stands still while the computer sleeps. */
const TIMER_MAX = 30_000;

export function serveReminderStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ReminderStore, (_params, self) => {
		const reminders = self.table(Reminders);
		// A start of its own, so a page from before a restart reads again.
		const revision = self.writable<number>(epochNow());
		const tell = () => revision.set(revision.value + 1);
		let live: Parameters<typeof self.tx>[1] | undefined;
		/** Up to when the pages know what came due. */
		let told = epochNow();
		const timer = self.open(
			async () => ({ handle: undefined as ReturnType<typeof setTimeout> | undefined }),
			(slot) => clearTimeout(slot.handle),
		);

		const look = async (ctx: Parameters<typeof self.tx>[1]) => {
			const now = epochNow();
			const since = told;
			const [came, next] = await self.tx(async (tx) => {
				// Index `by_time`.
				const past = query(Reminders)
					.where((row) => and(gt(row.at, since), lte(row.at, now)))
					.orderBy((row) => row.at, "asc");
				const ahead = query(Reminders)
					.where((row) => gt(row.at, now))
					.orderBy((row) => row.at, "asc");
				return [
					(await tx.page(reminders, past, 1)).items.length > 0,
					(await tx.page(reminders, ahead, 1)).items[0]?.at,
				] as const;
			}, ctx);
			told = now;
			// The clock went back: what was due may not be any more.
			if (came || now < since) tell();
			clearTimeout(timer.value.handle);
			if (live !== undefined && next !== undefined)
				timer.value.handle = setTimeout(lookSoon, Math.min(next - now, TIMER_MAX));
		};
		const lookSoon = () => {
			const ctx = live;
			if (ctx === undefined) return;
			void look(ctx).catch((error) => {
				if (ctx.abortSignal?.aborted === true) return;
				reportError("automations: the reminders could not be looked at", error, ctx);
				timer.value.handle = setTimeout(lookSoon, TIMER_MAX);
			});
		};

		const write = async <T>(act: (tx: Tx) => Promise<T>, ctx: Parameters<typeof self.tx>[1]): Promise<T> => {
			const done = await self.tx(act, ctx);
			tell();
			lookSoon();
			return done;
		};
		// Index `by_person`.
		const ofPerson = async (tx: Tx, person: PersonId): Promise<ReminderRecord[]> => {
			const theirs = query(Reminders)
				.where((row) => eq(row.person, person))
				.orderBy((row) => row.at, "asc");
			return (await tx.page(reminders, theirs, PAGE)).items as ReminderRecord[];
		};
		const mine = async (tx: Tx, person: PersonId, reminder: ReminderId): Promise<ReminderRecord> => {
			const row = await tx.get(reminders, { reminder });
			if (row === undefined || row.person !== person) throw noReminder(reminder);
			return row;
		};
		/** The one pressed, if it is due and still as its person saw it: else somebody was first. */
		const pressed = async (
			tx: Tx,
			{ person, reminder, at, now }: { person: PersonId; reminder: ReminderId; at: number; now: number },
		): Promise<ReminderRecord | undefined> => {
			const row = await tx.get(reminders, { reminder });
			return row?.person === person && row.at === at && row.at <= now ? row : undefined;
		};

		self.onLive(async (ctx) => {
			live = ctx;
			await look(ctx);
			await untilAborted(ctx).finally(() => {
				live = undefined;
			});
		});

		return {
			revision: self.derive([revision], ([now]) => now),
			ofPerson: ({ person }, ctx) => self.tx((tx) => ofPerson(tx, person), ctx),
			ofAgents: ({ session }, ctx) =>
				self.tx(async (tx) => {
					// Index `by_session`.
					const theirs = query(Reminders)
						.where((row) => and(eq(row.session, session), eq(row.agents, true)))
						.orderBy((row) => row.at, "asc");
					return (await tx.page(reminders, theirs, PAGE)).items as ReminderRecord[];
				}, ctx),
			add: ({ person, session, text, when, request, now }, ctx) =>
				write(async (tx) => {
					if (request !== "") {
						// Index `by_request`: one proposal makes one reminder.
						const asked = query(Reminders)
							.where((row) => eq(row.request, request))
							.orderBy((row) => row.at, "asc");
						const [before] = (await tx.page(reminders, asked, 1)).items;
						if (before?.person === person) return before;
						if (before !== undefined)
							throw invalid("args", "automations: somebody else already approved this reminder", {
								message: messages.message("approvedByOther"),
							});
					}
					if ((await ofPerson(tx, person)).length >= REMINDERS_MAX)
						throw invalid("args", `automations: ${REMINDERS_MAX} reminders is the most a person has`, {
							message: messages.message("tooManyReminders", REMINDERS_MAX),
						});
					const at = epochOf(startOf(when as ReminderWhen, now, request !== ""));
					const row: ReminderRecord = {
						reminder: uuidv7() as ReminderId,
						person,
						session,
						agents: session !== "",
						text: wordsOf(text),
						when,
						at,
						dueAt: at,
						request,
						madeAt: now,
					};
					tx.put(reminders, row);
					return row;
				}, ctx),
			change: ({ person, reminder, text, when, now }, ctx) =>
				write(async (tx) => {
					const row = await mine(tx, person, reminder);
					// The same time given again leaves it due, or put off, as it is.
					const moved = when !== undefined && JSON.stringify(when) !== JSON.stringify(row.when);
					const at = moved ? epochOf(startOf(when as ReminderWhen, now, false)) : row.at;
					tx.update(
						reminders,
						{ reminder },
						{
							agents: false,
							...(text === undefined ? {} : { text: wordsOf(text) }),
							...(moved ? { when, at, dueAt: at } : {}),
						},
					);
					return null;
				}, ctx),
			done: (args, ctx) =>
				write(async (tx) => {
					const row = await pressed(tx, args);
					if (row === undefined) return null;
					const { reminder } = row;
					if (row.when.kind === "once") tx.delete(reminders, { reminder });
					else {
						const at = epochOf(nextTime(row.when as ReminderWhen, row.at, args.now));
						tx.update(reminders, { reminder }, { at, dueAt: at });
					}
					return null;
				}, ctx),
			snooze: ({ until, ...args }, ctx) =>
				write(async (tx) => {
					const row = await pressed(tx, args);
					if (row === undefined) return null;
					const when = row.when as ReminderWhen;
					const next = when.kind === "once" ? until : Math.min(until, nextTime(when, row.at, args.now));
					tx.update(reminders, { reminder: row.reminder }, { at: epochOf(next) });
					return null;
				}, ctx),
			remove: ({ reminder, by }, ctx) =>
				write(async (tx) => {
					const row = await tx.get(reminders, { reminder });
					const may =
						row !== undefined &&
						("person" in by ? row.person === by.person : row.agents && row.session === by.session);
					if (!may) throw noReminder(reminder);
					tx.delete(reminders, { reminder });
					return null;
				}, ctx),
			look: async (_args, ctx) => {
				await look(ctx);
				return null;
			},
			forgetPersons: ({ persons }, ctx) =>
				write(async (tx) => {
					for (const person of persons)
						for (const { reminder } of await ofPerson(tx, person)) tx.delete(reminders, { reminder });
					return null;
				}, ctx),
		};
	});
}

/** When `when` comes first, set at `now`; `late`: a single time that has passed counts, as its card waited longer. */
function startOf(when: ReminderWhen, now: number, late: boolean): number {
	checkWhen(when);
	if (late && when.kind === "once") {
		const at = momentOf(when.day, when.time, when.zone);
		if (at <= now) return at;
	}
	return firstTime(when, now);
}

function wordsOf(text: string): string {
	const line = lineOf(text);
	if (line === "")
		throw invalid("args", "automations: a reminder needs words", { message: messages.message("missing", "text") });
	return line;
}

/** The refusal of a reminder that isn't there, or isn't the caller's: the same, so nobody learns of another's. */
const noReminder = (reminder: ReminderId) =>
	invalid("args", `automations: there is no reminder ${reminder} here`, {
		message: messages.message("noReminder"),
	});
