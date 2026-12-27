// The people's and the agents' way to the reminders, each call checked as who makes it.

import {
	type Admission,
	allow,
	type Ctx,
	constant,
	deny,
	epochNow,
	epochOf,
	type FacetHost,
	type PersonId,
	type PiRoamPrincipal,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { type AgentReminder, AgentReminders, type From, MyReminders } from "./reminder.ts";
import { type ReminderRecord, ReminderStore } from "./reminder-store.ts";
import { accessTo, makerOf, standing } from "./rights.ts";
import { AutomationStore } from "./store.ts";
import { checkWhen, firstTime, type ReminderWhen, tomorrowAt, whenText } from "./when.ts";

type Root = Ctx<PiRoamPrincipal>;

const NOT_PERSON: Admission<never> = deny("automations: people only");
const NOT_WORKER: Admission<never> = deny("automations: a session's agents only");
const NO_SESSION = "" as SessionId;

const HOUR = 60 * 60_000;
const MORNING = "09:00";

export function serveReminders(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		MyReminders,
		(_params, _principal, { person }, self) => {
			const store = self.get(ReminderStore, {});
			const runtime = self.registry(ServerRuntime);
			return {
				revision: store.revision,
				list: (_args, ctx) =>
					runtime.value.host.root(async (root) => {
						const now = epochNow();
						const rows = await store.ofPerson({ person }, root);
						const reminders = rows.map(async ({ reminder, text, when, at, dueAt, session }) => ({
							reminder,
							text,
							// Cast: the store takes no other.
							when: when as ReminderWhen,
							at,
							dueAt,
							due: at <= now,
							from: session === "" ? null : { session, state: await stateOf(session, person, root) },
						}));
						return { reminders: await Promise.all(reminders) };
					}, ctx),
				make: async ({ draft, proposed }, ctx) => {
					const { reminder } = await store.add(
						{
							...draft,
							person,
							session: proposed?.session ?? NO_SESSION,
							request: proposed?.request ?? "",
							now: epochNow(),
						},
						ctx,
					);
					return { reminder };
				},
				change: (changes, ctx) => store.change({ ...changes, person, now: epochNow() }, ctx),
				done: (shown, ctx) => store.done({ ...shown, person, now: epochNow() }, ctx),
				snooze: async ({ until, ...shown }, ctx) => {
					const now = epochNow();
					if (until !== "hour") checkWhen({ kind: "clock", time: MORNING, days: ["mon"], zone: until.tomorrowIn });
					const at = until === "hour" ? now + HOUR : tomorrowAt(MORNING, now, until.tomorrowIn);
					return store.snooze({ ...shown, person, now, until: epochOf(at) }, ctx);
				},
				remove: ({ reminder }, ctx) => store.remove({ reminder, by: { person } }, ctx),
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({ person: principal.person }) : NOT_PERSON),
		},
	);
	host.serve(
		AgentReminders,
		(_params, _principal, { session }, self) => {
			const store = self.get(ReminderStore, {});
			const automations = self.get(AutomationStore, {});
			const runtime = self.registry(ServerRuntime);
			/** Whether `asker` is certainly a person who asked here: as for automations, in a session a person began. */
			const isKnown = async (asker: PersonId, ctx: Root) =>
				!(await automations.born({ session }, ctx)) &&
				(await runtime.value.host.root(
					async (root) =>
						(await makerOf(session, root)) !== undefined &&
						(
							await accessTo({ kind: "person", person: asker }, session, root)
						).send,
					ctx,
				));
			return {
				remind: async ({ draft, asker }, ctx) => {
					const now = epochNow();
					// Before a person is asked about it.
					checkWhen(draft.when);
					firstTime(draft.when, now);
					if (asker === null || !(await isKnown(asker, ctx))) return { set: null, session };
					const row = await store.add({ ...draft, person: asker, session, request: "", now }, ctx);
					return { set: agentRow(row), session };
				},
				list: async (_args, ctx) => ({ reminders: (await store.ofAgents({ session }, ctx)).map(agentRow) }),
				remove: ({ reminder }, ctx) => store.remove({ reminder, by: { session } }, ctx),
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "worker" ? allow({ session: principal.session }) : NOT_WORKER),
		},
	);
}

/** How session `session` stands to `person`. */
async function stateOf(session: SessionId, person: PersonId, root: Root): Promise<From["state"]> {
	const at = await standing(session, root);
	if (at !== "") return at === "Gone" ? "gone" : "archived";
	return (await accessTo({ kind: "person", person }, session, root)).read ? "here" : "hidden";
}

const agentRow = ({ reminder, text, when, at }: ReminderRecord): AgentReminder => ({
	reminder,
	text,
	when: whenText(when as ReminderWhen),
	next: new Date(at).toISOString(),
	due: at <= epochNow(),
});
