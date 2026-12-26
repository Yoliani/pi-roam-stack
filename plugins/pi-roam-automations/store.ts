// The automations and their runs, one store per Pi. It checks no caller (`mine.ts` and `agents.ts` do) and starts nothing
// (`engine.ts` does); it decides what may happen once: a time is claimed, its run stored and the next time set in one
// commit, so no time runs twice, also when the Pi stops right after.

import {
	and,
	arr,
	bool,
	EpochMs,
	epochNow,
	epochOf,
	eq,
	evolveTable,
	type FacetHost,
	gt,
	int,
	invalid,
	json,
	lte,
	method,
	nul,
	obj,
	oneOf,
	opt,
	PersonId,
	type PiRoamPrincipal,
	query,
	SessionId,
	type Static,
	str,
	type Tx,
	union,
	uuidv7,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { LocationChoice } from "@earendil-works/pi-roam/v1/sessions";
import { messages } from "./messages.ts";
import {
	type AutomationId,
	FAILURES_MAX,
	Left,
	Owner,
	Paused,
	PERSON_MAX,
	RUNS_KEPT,
	type RunId,
	RunState,
	RunWhy,
	SESSION_MAX,
	Tidy,
} from "./own.ts";
import { automationsPlugin } from "./plugin.ts";
import { firstTime, NEVER, nextTime, StoredWhen, type When } from "./when.ts";

const Id = str<AutomationId>();
const Run = str<RunId>();

/** `Target` as it is stored: its folder placed, without bounds. */
export const StoredTarget = union([
	obj({ kind: oneOf("session"), session: str<SessionId>() }),
	obj({
		kind: oneOf("new"),
		place: str<WorkspaceId>(),
		location: union([LocationChoice, nul()]),
		model: union([ModelChoice, nul()]),
	}),
]);
export type StoredTarget = Static<typeof StoredTarget>;

const AUTOMATION = {
	automation: Id,
	/** Whom it acts for: a person, or else a session's agents; the other is `""`. */
	person: PersonId,
	session: SessionId,
	name: str(),
	task: str(),
	when: StoredWhen,
	target: StoredTarget,
	/** `NEVER`: no next run. */
	nextAt: EpochMs,
	paused: str(),
	/** Failed runs in a row. */
	failures: int(),
	/** The request it was approved in; `""`: none. */
	request: str(),
	madeAt: EpochMs,
};

export const AutomationsV1 = automationsPlugin.table("automations", {
	version: 1,
	columns: {
		...AUTOMATION,
		when: json(StoredWhen, { version: 1 }),
		target: json(StoredTarget, { version: 1 }),
	},
	key: ["automation"],
	indexes: {
		by_due: ["paused", "nextAt", "automation"],
		by_person: ["person", "madeAt", "automation"],
		by_session: ["session", "madeAt", "automation"],
	},
});

/** Version 2: whether its finished sessions are archived; on for those made before. */
const Automations = evolveTable(AutomationsV1, (t) => t.add("archive", bool({ default: true })));

/** An automation as it is stored. */
export const AutomationRecord = obj({ ...AUTOMATION, archive: bool(), paused: Paused });
export type AutomationRecord = Static<typeof AutomationRecord>;

const RUN = {
	run: Run,
	automation: Id,
	/** Whether it is under way. */
	open: bool(),
	state: str(),
	why: str(),
	detail: str(),
	cause: str(),
	dueAt: EpochMs,
	at: EpochMs,
	/** When its task was sent, and when it ended; `0`: not yet. */
	sentAt: EpochMs,
	endedAt: EpochMs,
	/** What it sends: a change of the automation meanwhile is the next run's. */
	name: str(),
	task: str(),
	target: StoredTarget,
	/** Its session and conversation, `""` until they are known. */
	session: SessionId,
	conversation: ConversationKey,
	answer: str(),
	model: str(),
	skipped: int(),
	/** Whose new sessions it counts among (`person`), from `newAt` on; `0`: it made none. */
	person: PersonId,
	newAt: EpochMs,
};

export const RunsV1 = automationsPlugin.table("runs", {
	version: 1,
	columns: { ...RUN, target: json(StoredTarget, { version: 1 }), conversation: str<ConversationKey>() },
	key: ["run"],
	indexes: {
		by_automation: ["automation", "at", "run"],
		by_open: ["open", "at", "run"],
		by_new: ["person", "newAt", "run"],
		by_session: ["session", "at", "run"],
	},
});

/**
 * Version 2: what becomes of its session (`Tidy`), why that was left, and the place it was archived in. Of the runs
 * before it nothing is to be done.
 */
const Runs = evolveTable(RunsV1, (t) =>
	t
		.add("tidy", str({ default: "" }))
		.add("left", str({ default: "" }))
		.add("home", str({ default: "" }))
		.index("by_tidy", ["tidy", "at", "run"]),
);

export const RunRecord = obj({
	...RUN,
	tidy: Tidy,
	left: Left,
	home: str<WorkspaceId>(),
	conversation: str<ConversationKey>(),
	state: RunState,
	why: RunWhy,
	cause: oneOf("time", "hand"),
});
export type RunRecord = Static<typeof RunRecord>;

const NO_PERSON = "" as PersonId;
const NO_SESSION = "" as SessionId;
const NO_CONVERSATION = "" as ConversationKey;
const DAY = 24 * 60 * 60_000;

/** What of an automation a change may set. */
const Changes = {
	name: opt(str()),
	task: opt(str()),
	when: opt(StoredWhen),
	target: opt(StoredTarget),
	archive: opt(bool()),
};

export const AutomationStore = automationsPlugin.local("store", {
	version: 2,
	params: {},
	members: {
		/** Moves with every change. */
		revision: int(),
		/** When the next automation is due; `NEVER`: none. */
		nextDue: EpochMs,
		get: method(obj({ automation: Id }), union([AutomationRecord, nul()])),
		ofOwner: method(obj({ owner: Owner }), arr(AutomationRecord)),
		/** Those that sessions' agents set for themselves. */
		ofAgents: method(obj({}), arr(AutomationRecord)),
		add: method(
			obj({
				owner: Owner,
				name: str(),
				task: str(),
				when: StoredWhen,
				target: StoredTarget,
				archive: bool(),
				request: str(),
				now: EpochMs,
			}),
			AutomationRecord,
		),
		change: method(obj({ automation: Id, now: EpochMs, ...Changes }), AutomationRecord),
		pause: method(obj({ automation: Id, why: Paused }), AutomationRecord),
		resume: method(obj({ automation: Id, now: EpochMs }), AutomationRecord),
		remove: method(obj({ automation: Id })),
		run: method(obj({ run: Run }), union([RunRecord, nul()])),
		runsOf: method(obj({ automation: Id }), arr(RunRecord)),
		newest: method(obj({ automation: Id }), union([RunRecord, nul()])),
		open: method(obj({}), arr(RunRecord)),
		/**
		 * Claims what is due at `now`: a run each, and its next time. Where a run is still under way the time is left
		 * out and counted there, but for a single run, which waits (`waits`).
		 */
		claimDue: method(obj({ now: EpochMs }), obj({ runs: arr(Run), waits: bool() })),
		/** Claims a run asked for by hand; refused while one is under way. */
		claimNow: method(obj({ automation: Id, now: EpochMs }), Run),
		/** Says that its session is about to be made; `false`: `max` were in the last 24 hours, or it is over. */
		making: method(obj({ run: Run, now: EpochMs, max: int() }), bool()),
		/** Its session and conversation, its task on the way. */
		sending: method(obj({ run: Run, session: SessionId, conversation: str<ConversationKey>(), now: EpochMs })),
		going: method(obj({ run: Run, state: oneOf("working", "waiting"), answer: str(), model: str() })),
		/** Ends it, once; `pause`: its automation too. */
		end: method(
			obj({
				run: Run,
				state: oneOf("done", "failed", "stopped"),
				why: RunWhy,
				detail: str(),
				answer: str(),
				model: str(),
				pause: Paused,
				now: EpochMs,
			}),
		),
		/** The runs whose session is still to be archived, or was being. */
		untidy: method(obj({}), arr(Run)),
		/** Takes on what is due of run `run`, once; `false`: nothing is, or its automation keeps its sessions now. */
		archiving: method(obj({ run: Run }), bool()),
		/** What became of it. */
		tidied: method(obj({ run: Run, tidy: oneOf("", "archived", "left"), left: Left, home: str<WorkspaceId>() })),
		/** Whether an automation is still to wake session `session`. */
		wakes: method(obj({ session: SessionId }), bool()),
		forgetSession: method(obj({ session: SessionId })),
		forgetPersons: method(obj({ persons: arr(PersonId) })),
	},
});

/** More than any table holds of what is read whole: an owner's automations, an automation's runs. */
const WHOLE = 1_000;

/** Casts: only this store writes the texts of these columns. */
const automationOf = (row: Omit<AutomationRecord, "paused"> & { readonly paused: string }) => row as AutomationRecord;
const runOf = (row: { readonly run: RunId }) => row as RunRecord;

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(AutomationStore, (_params, self) => {
		const automations = self.table(Automations);
		const runs = self.table(Runs);
		// A start of its own, so a page from before a restart reads again.
		const revision = self.writable<number>(epochNow());
		// Index `by_due`: those not paused, the earliest first.
		const due = self.query(
			automations,
			query(Automations)
				.where((row) => and(eq(row.paused, ""), gt(row.nextAt, epochOf(NEVER))))
				.orderBy((row) => row.nextAt, "asc"),
			1,
		);
		// Index `by_automation`.
		const runsOf = (automation: AutomationId) =>
			query(Runs)
				.where((row) => eq(row.automation, automation))
				.orderBy((row) => row.at, "desc");
		// Index `by_open`.
		const openRuns = query(Runs)
			.where((row) => eq(row.open, true))
			.orderBy((row) => row.at, "asc");

		const write = async <T>(act: (tx: Tx) => Promise<T>, ctx: Parameters<typeof self.tx>[1]): Promise<T> => {
			const done = await self.tx(act, ctx);
			revision.set(revision.value + 1);
			return done;
		};
		const found = async (tx: Tx, automation: AutomationId) => {
			const row = await tx.get(automations, { automation });
			if (row === undefined) throw noAutomation(automation);
			return automationOf(row);
		};
		const openOf = async (tx: Tx, automation: AutomationId) => {
			const [newest] = (await tx.page(runs, runsOf(automation), 1)).items;
			return newest?.open === true ? runOf(newest) : undefined;
		};
		const set = async (tx: Tx, row: AutomationRecord, fields: Partial<AutomationRecord>) => {
			tx.update(automations, { automation: row.automation }, fields);
			return { ...row, ...fields };
		};
		/** Stores a run of `row`, and drops the oldest past those kept. */
		const claim = async (tx: Tx, row: AutomationRecord, cause: "time" | "hand", dueAt: EpochMs, now: EpochMs) => {
			const kept = (await tx.page(runs, runsOf(row.automation), WHOLE)).items;
			for (const old of kept.slice(RUNS_KEPT - 1)) tx.delete(runs, { run: old.run });
			const run = uuidv7() as RunId;
			tx.put(runs, {
				run,
				automation: row.automation,
				open: true,
				state: "claimed",
				why: "",
				detail: "",
				cause,
				dueAt,
				at: now,
				sentAt: epochOf(0),
				endedAt: epochOf(0),
				name: row.name,
				task: row.task,
				target: row.target,
				session: NO_SESSION,
				conversation: NO_CONVERSATION,
				answer: "",
				model: "",
				skipped: 0,
				tidy: "",
				left: "",
				home: "",
				person: row.person,
				newAt: epochOf(0),
			});
			return run;
		};
		/** Sets `fields` of run `run` while it is under way. */
		const onOpen = (run: RunId, fields: Partial<RunRecord>, ctx: Parameters<typeof self.tx>[1]) =>
			write(async (tx) => {
				const row = await tx.get(runs, { run });
				if (row?.open === true) tx.update(runs, { run }, fields);
				return null;
			}, ctx);
		const removeWith = async (tx: Tx, automation: AutomationId) => {
			for (const { run } of (await tx.page(runs, runsOf(automation), WHOLE)).items) tx.delete(runs, { run });
			tx.delete(automations, { automation });
		};
		// Index `by_person`, `by_session`: the oldest first.
		const ownedBy = (owner: Owner) =>
			owner.kind === "person"
				? query(Automations)
						.where((row) => eq(row.person, owner.person))
						.orderBy((row) => row.madeAt, "asc")
				: query(Automations)
						.where((row) => eq(row.session, owner.session))
						.orderBy((row) => row.madeAt, "asc");

		return {
			revision: self.derive([revision], ([now]) => now),
			nextDue: self.derive([due], ([rows]) => rows[0]?.nextAt ?? epochOf(NEVER)),
			get: ({ automation }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(automations, { automation });
					return row === undefined ? null : automationOf(row);
				}, ctx),
			ofOwner: ({ owner }, ctx) =>
				self.tx(async (tx) => (await tx.page(automations, ownedBy(owner), WHOLE)).items.map(automationOf), ctx),
			ofAgents: (_args, ctx) =>
				self.tx(
					async (tx) =>
						(
							await tx.page(
								automations,
								query(Automations)
									.where((row) => eq(row.person, NO_PERSON))
									.orderBy((row) => row.madeAt, "asc"),
								WHOLE,
							)
						).items.map(automationOf),
					ctx,
				),
			add: ({ owner, now, request, ...draft }, ctx) =>
				write(async (tx) => {
					const own = (await tx.page(automations, ownedBy(owner), WHOLE)).items;
					const before = request === "" ? undefined : own.find((row) => row.request === request);
					if (before !== undefined) return automationOf(before);
					const max = owner.kind === "person" ? PERSON_MAX : SESSION_MAX;
					if (own.length >= max)
						throw invalid("args", `automations: ${max} automations is the most one may have: remove one first`, {
							message: messages.message("tooMany", max),
						});
					const row: AutomationRecord = {
						...draft,
						automation: uuidv7() as AutomationId,
						person: owner.kind === "person" ? owner.person : NO_PERSON,
						session: owner.kind === "agent" ? owner.session : NO_SESSION,
						nextAt: epochOf(firstTime(draft.when as When, now)),
						paused: "",
						failures: 0,
						request,
						madeAt: now,
					};
					tx.put(automations, row);
					return row;
				}, ctx),
			change: ({ automation, now, ...changes }, ctx) =>
				write(async (tx) => {
					const row = await found(tx, automation);
					const { when } = changes;
					// The same time given again keeps the next run as it is.
					const moved = when !== undefined && JSON.stringify(when) !== JSON.stringify(row.when);
					return set(tx, row, {
						...changes,
						...(moved ? { nextAt: epochOf(firstTime(when as When, now)) } : {}),
					});
				}, ctx),
			pause: ({ automation, why }, ctx) =>
				write(async (tx) => set(tx, await found(tx, automation), { paused: why }), ctx),
			resume: ({ automation, now }, ctx) =>
				write(async (tx) => {
					const row = await found(tx, automation);
					const when = row.when as When;
					// What came due while it was paused is not made up for.
					const nextAt = when.kind === "once" ? firstTime(when, now) : nextTime(when, row.nextAt, now);
					return set(tx, row, { paused: "", failures: 0, nextAt: epochOf(nextAt) });
				}, ctx),
			remove: ({ automation }, ctx) =>
				write(async (tx) => {
					await removeWith(tx, automation);
					return null;
				}, ctx),
			run: ({ run }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(runs, { run });
					return row === undefined ? null : runOf(row);
				}, ctx),
			runsOf: ({ automation }, ctx) =>
				self.tx(async (tx) => (await tx.page(runs, runsOf(automation), RUNS_KEPT)).items.map(runOf), ctx),
			newest: ({ automation }, ctx) =>
				self.tx(async (tx) => {
					const [row] = (await tx.page(runs, runsOf(automation), 1)).items;
					return row === undefined ? null : runOf(row);
				}, ctx),
			open: (_args, ctx) => self.tx(async (tx) => (await tx.page(runs, openRuns, WHOLE)).items.map(runOf), ctx),
			claimDue: async ({ now }, ctx) => {
				const claimed: RunId[] = [];
				let waits = false;
				await self.tx(async (tx) => {
					claimed.length = 0;
					waits = false;
					const page = await tx.page(
						automations,
						query(Automations)
							.where((row) => and(eq(row.paused, ""), gt(row.nextAt, epochOf(NEVER)), lte(row.nextAt, now)))
							.orderBy((row) => row.nextAt, "asc"),
						WHOLE,
					);
					for (const row of page.items.map(automationOf)) {
						const under = await openOf(tx, row.automation);
						const when = row.when as When;
						if (under === undefined) claimed.push(await claim(tx, row, "time", row.nextAt, now));
						else if (when.kind === "once") {
							waits = true;
							continue;
						} else tx.update(runs, { run: under.run }, { skipped: under.skipped + 1 });
						tx.update(
							automations,
							{ automation: row.automation },
							{ nextAt: epochOf(nextTime(when, row.nextAt, now)) },
						);
					}
				}, ctx);
				revision.set(revision.value + 1);
				return { runs: claimed, waits };
			},
			claimNow: ({ automation, now }, ctx) =>
				write(async (tx) => {
					const row = await found(tx, automation);
					if ((await openOf(tx, automation)) !== undefined)
						throw invalid("args", "automations: a run of it is still under way", {
							message: messages.message("underWay"),
						});
					return claim(tx, row, "hand", now, now);
				}, ctx),
			making: ({ run, now, max }, ctx) =>
				write(async (tx) => {
					const row = await tx.get(runs, { run });
					// Stopped, or its automation removed, while its rights were looked at.
					if (row?.open !== true) return false;
					// Index `by_new`.
					const made = await tx.page(
						runs,
						query(Runs)
							.where((each) => and(eq(each.person, row.person), gt(each.newAt, epochOf(now - DAY))))
							.orderBy((each) => each.newAt, "asc"),
						max,
					);
					if (made.items.length >= max) return false;
					tx.update(runs, { run }, { state: "making", newAt: now });
					return true;
				}, ctx),
			sending: ({ run, session, conversation, now }, ctx) =>
				onOpen(run, { state: "sending", session, conversation, sentAt: now }, ctx),
			going: ({ run, ...now }, ctx) => onOpen(run, now, ctx),
			end: ({ run, pause, now, ...end }, ctx) =>
				write(async (tx) => {
					const row = await tx.get(runs, { run });
					if (row === undefined || !row.open) return null;
					const of = await tx.get(automations, { automation: row.automation });
					// Only a session it made itself, and only one that came to its end.
					const due =
						end.state === "done" && row.target.kind === "new" && row.session !== "" && of?.archive === true;
					tx.update(runs, { run }, { ...end, open: false, endedAt: now, tidy: due ? "due" : "" });
					if (of === undefined) return null;
					const failures = end.state === "failed" ? of.failures + 1 : end.state === "done" ? 0 : of.failures;
					const why = pause !== "" ? pause : failures >= FAILURES_MAX ? "failures" : "";
					// Paused already, it keeps its reason.
					const paused = of.paused === "" ? why : of.paused;
					tx.update(automations, { automation: row.automation }, { failures, paused });
					return null;
				}, ctx),
			// Index `by_tidy`.
			untidy: (_args, ctx) =>
				self.tx(async (tx) => {
					const found: RunId[] = [];
					for (const tidy of ["due", "archiving"]) {
						const of = query(Runs)
							.where((row) => eq(row.tidy, tidy))
							.orderBy((row) => row.at, "asc");
						for (const { run } of (await tx.page(runs, of, WHOLE)).items) found.push(run);
					}
					return found;
				}, ctx),
			archiving: ({ run }, ctx) =>
				write(async (tx) => {
					const row = await tx.get(runs, { run });
					if (row?.tidy !== "due") return false;
					const of = await tx.get(automations, { automation: row.automation });
					const goes = of?.archive === true;
					tx.update(runs, { run }, { tidy: goes ? "archiving" : "" });
					return goes;
				}, ctx),
			tidied: ({ run, ...now }, ctx) =>
				write(async (tx) => {
					const row = await tx.get(runs, { run });
					if (row?.tidy === "archiving") tx.update(runs, { run }, now);
					return null;
				}, ctx),
			wakes: ({ session }, ctx) =>
				self.tx(async (tx) => {
					// Index `by_due`: all that are to run again.
					const { items } = await tx.page(
						automations,
						query(Automations)
							.where((row) => and(eq(row.paused, ""), gt(row.nextAt, epochOf(NEVER))))
							.orderBy((row) => row.nextAt, "asc"),
						10 * WHOLE,
					);
					return items.some(({ target }) => target.kind === "session" && target.session === session);
				}, ctx),
			forgetSession: ({ session }, ctx) =>
				write(async (tx) => {
					for (const { automation } of (await tx.page(automations, ownedBy({ kind: "agent", session }), WHOLE))
						.items)
						await removeWith(tx, automation);
					// Index `by_session`: a run keeps its place in the history, without its session.
					const of = await tx.page(
						runs,
						query(Runs)
							.where((row) => eq(row.session, session))
							.orderBy((row) => row.at, "asc"),
						WHOLE,
					);
					for (const { run } of of.items) tx.update(runs, { run }, { session: NO_SESSION, answer: "" });
					return null;
				}, ctx),
			forgetPersons: ({ persons }, ctx) =>
				write(async (tx) => {
					for (const person of persons)
						for (const { automation } of (await tx.page(automations, ownedBy({ kind: "person", person }), WHOLE))
							.items)
							await removeWith(tx, automation);
					return null;
				}, ctx),
		};
	});
}

/** The refusal of an automation that isn't there, or isn't the caller's: the same, so nobody learns of another's. */
export function noAutomation(automation: AutomationId) {
	return invalid("args", `automations: there is no automation ${automation} here`, {
		message: messages.message("noAutomation"),
	});
}

/** Whom `row` acts for. */
export const ownerOf = ({ person, session }: Pick<AutomationRecord, "person" | "session">): Owner =>
	person === "" ? { kind: "agent", session } : { kind: "person", person };
