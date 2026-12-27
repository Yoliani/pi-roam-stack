// A person's reminders as they cross the wire: a line that shows for them once it is due, and stays until they deal with
// it. A reminder wakes nothing: no agent, no session, no model. `MyReminders` is the person's, `AgentReminders` that of a
// session's agents.

import {
	arr,
	type Brand,
	bool,
	EpochMs,
	int,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	PersonId,
	type RequestId,
	Server,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { automationsPlugin } from "./plugin.ts";
import { ReminderWhen, Zone } from "./when.ts";

export type ReminderId = Brand<string, "edgardo.automations.reminder">;
export const ReminderId = str<ReminderId>({ min: 1, max: 64 });

export const TEXT_MAX = 500;

/** The most reminders a person has, those agents set for them counted. */
export const REMINDERS_MAX = 100;

export const Text = str({ min: 1, max: TEXT_MAX });

export const ReminderDraft = obj({ text: Text, when: ReminderWhen });
export type ReminderDraft = Static<typeof ReminderDraft>;

/** `text` as a reminder keeps it: one line. */
export const lineOf = (text: string): string => text.replace(/\s*[\r\n]+\s*/g, " ").trim();

/** The session a reminder was set from, as its person stands to it now: `hidden`, they may not read it. */
export const From = obj({ session: SessionId, state: oneOf("here", "archived", "gone", "hidden") });
export type From = Static<typeof From>;

export const ReminderRow = obj({
	reminder: ReminderId,
	text: str(),
	when: ReminderWhen,
	/** When it shows, or has shown since; put off, later than `dueAt`. */
	at: EpochMs,
	/** When what it stands for came first. */
	dueAt: EpochMs,
	due: bool(),
	/** `null`: its person wrote it, on the page. */
	from: union([From, nul()]),
});
export type ReminderRow = Static<typeof ReminderRow>;

const One = obj({ reminder: ReminderId });

/**
 * One that is due, by the `at` its presser saw: a press on another device came first when that has moved, and nothing is
 * done twice.
 */
const Shown = { reminder: ReminderId, at: EpochMs };

/** The reminders of the person who holds it. `revision` moves with every change, and as one comes due. */
export const MyReminders = automationsPlugin.remote("my-reminders", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	state: { revision: int() },
	methods: {
		/** The earliest first. */
		list: method(obj({}), obj({ reminders: arr(ReminderRow) })),
		/** Makes one; with `request`, the one an agent of `session` proposed there, once however often it is asked. */
		make: method(
			obj({
				draft: ReminderDraft,
				proposed: opt(obj({ request: str<RequestId>({ min: 1, max: 200 }), session: SessionId })),
			}),
			One,
		),
		change: method(obj({ reminder: ReminderId, text: opt(Text), when: opt(ReminderWhen) })),
		/** Ends it; a repeating one comes again at its next time. */
		done: method(obj(Shown)),
		/** Has it come again in an hour, or tomorrow at nine in `zone`. */
		snooze: method(obj({ ...Shown, until: union([lit("hour"), obj({ tomorrowIn: Zone })]) })),
		remove: method(One),
	},
});

/** A reminder as an agent reads it. */
export const AgentReminder = obj({
	reminder: ReminderId,
	text: str(),
	when: str(),
	next: str(),
	due: bool(),
});
export type AgentReminder = Static<typeof AgentReminder>;

/** The reminders a session's agents set there for people, for its own worker. */
export const AgentReminders = automationsPlugin.remote("agent-reminders", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: {},
	methods: {
		/**
		 * Sets one for `asker`, who wrote last to the agent. `null`: nobody did, or they may not write there, so a person is to be
		 * asked, with a card in `session`.
		 */
		remind: method(
			obj({ draft: ReminderDraft, asker: union([PersonId, nul()]) }),
			obj({ set: union([AgentReminder, nul()]), session: SessionId }),
		),
		list: method(obj({}), obj({ reminders: arr(AgentReminder) })),
		remove: method(One),
	},
});
