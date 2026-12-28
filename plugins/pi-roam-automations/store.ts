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
	type FolderPath,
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
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { ConversationKey, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { LocationChoice } from "@earendil-works/pi-roam/v1/sessions";
import { endOf, isReason, printOf } from "./checks.ts";
import { Happened, heard, type Known, Looked, stillNews, Trouble, Want } from "./events.ts";
import { messages } from "./messages.ts";
import {
	type AutomationId,
	CHECKS_MAX,
	CheckResult,
	FAILURES_MAX,
	GITHUB_RUNS_MAX,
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
	WakesIf,
} from "./own.ts";
import { automationsPlugin } from "./plugin.ts";
import { EVERY_MIN, firstTime, NEVER, nextTime, StoredTimedWhen, StoredWhen, type When } from "./when.ts";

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

/** `Command` as it is stored: its folder placed, without bounds. */
export const StoredCommand = obj({
	line: str(),
	location: obj({ machine: str<MachineId>(), folder: str<FolderPath>() }),
	wakes: WakesIf,
	text: str(),
	seconds: int(),
});
export type StoredCommand = Static<typeof StoredCommand>;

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
		when: json(StoredTimedWhen, { version: 1 }),
		target: json(StoredTarget, { version: 1 }),
	},
	key: ["automation"],
	indexes: {
		by_due: ["paused", "nextAt", "automation"],
		by_person: ["person", "madeAt", "automation"],
		by_session: ["session", "madeAt", "automation"],
	},
});

/**
 * Version 2: whether its finished sessions are archived, on for those made before; and for one an agent set, who made
 * its session (`maker`), among whose automations it counts.
 */
export const AutomationsV2 = evolveTable(AutomationsV1, (t) =>
	t
		.add("archive", bool({ default: true }))
		.add("maker", str({ default: "" }))
		.index("by_maker", ["maker", "madeAt", "automation"])
		.index("by_request", ["request", "madeAt", "automation"]),
);

/** Version 3: `when` may also be GitHub. */
export const AutomationsV3 = evolveTable(AutomationsV2, (t) =>
	// Cast: all that was stored before is stored the same way now.
	t.json("when", json(StoredWhen, { version: 2, migrate: (old) => old as Static<typeof StoredWhen> })),
);

/**
 * Version 4: the command it runs first, none for those made before; the print of what that printed last (`printOf`),
 * where a difference counts; and how many times in a row it could not be run.
 */
const Automations = evolveTable(AutomationsV3, (t) =>
	t
		.add("command", opt(json(StoredCommand, { version: 1 })))
		.add("print", str({ default: "" }))
		.add("misses", int({ default: 0 })),
);

/** For each automation that waits for GitHub: what it knows (`Known`), and why GitHub couldn't be read last. */
const Listening = automationsPlugin.table("listening", {
	version: 1,
	columns: {
		automation: Id,
		/** Since when it listens, made, changed or resumed: nothing from before counts. */
		since: EpochMs,
		seen: json(arr(str()), { version: 1 }),
		waiting: json(arr(Happened), { version: 1 }),
		trouble: opt(json(Trouble, { version: 1 })),
	},
	key: ["automation"],
});

/** The new sessions a person's automations started, a day long: apart from the runs, which go with their automation. */
const Starts = automationsPlugin.table("starts", {
	version: 1,
	columns: { run: Run, person: PersonId, at: EpochMs },
	key: ["run"],
	indexes: { by_person: ["person", "at", "run"] },
});

/**
 * What is known of a session beside its automations, which its agents may remove: whether a run made it, and when an
 * automation its agents set last woke it (`0`: never).
 */
const Sessions = automationsPlugin.table("sessions", {
	version: 1,
	columns: { session: SessionId, born: bool(), wokenAt: EpochMs },
	key: ["session"],
});

/** An automation as it is stored. */
export const AutomationRecord = obj({
	...AUTOMATION,
	archive: bool(),
	maker: PersonId,
	paused: Paused,
	command: opt(StoredCommand),
	print: str(),
	misses: int(),
});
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
export const RunsV2 = evolveTable(RunsV1, (t) =>
	t
		.add("tidy", str({ default: "" }))
		.add("left", str({ default: "" }))
		.add("home", str({ default: "" }))
		.index("by_tidy", ["tidy", "at", "run"]),
);

/** Version 3: what happened on GitHub, for a run that started by it. */
export const RunsV3 = evolveTable(RunsV2, (t) => t.add("events", opt(json(arr(Happened), { version: 1 }))));

/**
 * Version 4: its command, when that was started (`0`: not yet) and how it ended; the end of what it printed, only from
 * then until its agent was told; and for quiet ones, how many checks the run stands for.
 */
const Runs = evolveTable(RunsV3, (t) =>
	t
		.add("command", opt(json(StoredCommand, { version: 1 })))
		.add("checkedAt", int({ default: 0 }))
		.add("result", opt(json(CheckResult, { version: 1 })))
		.add("output", str({ default: "" }))
		.add("isCut", bool({ default: false }))
		.add("checks", int({ default: 0 })),
);

export const RunRecord = obj({
	...RUN,
	tidy: Tidy,
	left: Left,
	home: str<WorkspaceId>(),
	conversation: str<ConversationKey>(),
	state: RunState,
	why: RunWhy,
	cause: oneOf("time", "hand", "github"),
	events: opt(arr(Happened)),
	command: opt(StoredCommand),
	checkedAt: int(),
	result: opt(CheckResult),
	output: str(),
	isCut: bool(),
	checks: int(),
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
	/** `null`: none any more. */
	command: opt(union([StoredCommand, nul()])),
};

/** Who changes an automation: the agents of its session may not undo what a person or a limit did. */
const By = oneOf("person", "agent");

export const AutomationStore = automationsPlugin.local("store", {
	version: 4,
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
				command: opt(StoredCommand),
				/** For an agent's: who made its session. */
				maker: PersonId,
				request: str(),
				/** For one that waits for GitHub: the ids of all that is there now. */
				there: opt(arr(str())),
				now: EpochMs,
			}),
			AutomationRecord,
		),
		change: method(
			obj({ automation: Id, by: By, now: EpochMs, there: opt(arr(str())), ...Changes }),
			AutomationRecord,
		),
		/** One paused already keeps its reason, unless a person pauses it. */
		pause: method(obj({ automation: Id, by: By }), AutomationRecord),
		resume: method(obj({ automation: Id, by: By, now: EpochMs, there: opt(arr(str())) }), AutomationRecord),
		/** Pauses it for `why`, unless it is paused. */
		halt: method(obj({ automation: Id, why: Paused })),
		/** Those that wait for GitHub and aren't paused. */
		listening: method(obj({}), arr(AutomationRecord)),
		/** Takes in all that is on GitHub for one of them, as `want` asked: what is new has it run. */
		looked: method(obj({ automation: Id, want: Want, looked: Looked })),
		/** Why GitHub couldn't be read for it last. */
		troubleOf: method(obj({ automation: Id }), union([Trouble, nul()])),
		remove: method(obj({ automation: Id, by: By })),
		/** Whether a run made session `session`. */
		born: method(obj({ session: SessionId }), bool()),
		run: method(obj({ run: Run }), union([RunRecord, nul()])),
		runsOf: method(obj({ automation: Id }), arr(RunRecord)),
		/** Its run under way, else its newest. */
		last: method(obj({ automation: Id }), union([RunRecord, nul()])),
		/** Its runs under way: one, or more that an older version let start. */
		underWay: method(obj({ automation: Id }), arr(RunRecord)),
		open: method(obj({}), arr(RunRecord)),
		/**
		 * Claims what is due at `now`: a run each, and its next time. Where a run is still under way the time is left
		 * out and counted there, but for a single run, which waits (`waits`).
		 */
		claimDue: method(obj({ now: EpochMs }), obj({ runs: arr(Run), waits: bool() })),
		/** Claims a run asked for by hand; refused while one is under way. */
		claimNow: method(obj({ automation: Id, now: EpochMs }), Run),
		/** Says that its command is about to be started, once; `false`: it is over. */
		checking: method(obj({ run: Run, now: EpochMs }), bool()),
		/**
		 * Takes in how its command ended. `true`: that is a reason to start its agent, and it goes on; else it is over and
		 * quiet, one with those right before it.
		 */
		checked: method(obj({ run: Run, result: CheckResult, output: str(), now: EpochMs }), bool()),
		/** Ends it as one whose command could not be run; too many in a row pause its automation. */
		missed: method(obj({ run: Run, why: RunWhy, detail: str(), now: EpochMs })),
		/** Says that its session is about to be made; `false`: `max` were in the last 24 hours, or it is over. */
		making: method(obj({ run: Run, now: EpochMs, max: int() }), bool()),
		/** Its session and conversation, its task on the way. */
		sending: method(
			obj({ run: Run, session: SessionId, conversation: str<ConversationKey>(), born: bool(), now: EpochMs }),
		),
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
		/** Those of `sessions` that an automation is still to wake, or whose run in them is under way. */
		woken: method(obj({ sessions: arr(SessionId) }), arr(SessionId)),
		forgetSession: method(obj({ session: SessionId })),
		forgetPersons: method(obj({ persons: arr(PersonId) })),
	},
});

/** How many rows a page of what is read whole has. */
const PAGE = 500;

/** The shortest time between two runs that a session's agents cause, over all the automations they set, in ms. */
const APART = EVERY_MIN * 60_000;

/** What the store has to know to have an automation wait for GitHub was not given. */
const NOT_READ = () => invalid("args", "automations: what is on GitHub now was not read");

/** Casts: only this store writes the texts of these columns. */
const automationOf = (row: { readonly automation: AutomationId }) => row as AutomationRecord;
const runOf = (row: { readonly run: RunId }) => row as RunRecord;

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(AutomationStore, (_params, self) => {
		const automations = self.table(Automations);
		const runs = self.table(Runs);
		const starts = self.table(Starts);
		const sessions = self.table(Sessions);
		const listening = self.table(Listening);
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
		// Index `by_open`: few are, whatever the clock said when they started.
		const openOf = async (tx: Tx, automation: AutomationId): Promise<RunRecord[]> => {
			const of = query(Runs)
				.where((row) => and(eq(row.open, true), eq(row.automation, automation)))
				.orderBy((row) => row.at, "desc");
			return (await tx.page(runs, of, PAGE)).items.map(runOf);
		};
		const lastOf = async (tx: Tx, automation: AutomationId): Promise<RunRecord | null> => {
			const [open] = await openOf(tx, automation);
			if (open !== undefined) return open;
			const [newest, before] = (await tx.page(runs, runsOf(automation), 2)).items.map(runOf);
			// Checks that stay quiet don't hide that its agent failed.
			if (newest?.state === "quiet" && before?.state === "failed" && before.result !== undefined) return before;
			return newest ?? null;
		};
		/** Every automation of `of`, however many. */
		const every = async (tx: Tx, of: ReturnType<typeof ownedBy>): Promise<AutomationRecord[]> => {
			const found: AutomationRecord[] = [];
			let after: string | undefined;
			do {
				const page = await tx.page(automations, of, PAGE, after === undefined ? {} : { after });
				found.push(...page.items.map(automationOf));
				after = page.next;
			} while (after !== undefined);
			return found;
		};
		/** Refuses the agents of `session` anything new while something there is paused that isn't theirs to resume. */
		const checkHeld = async (tx: Tx, session: SessionId) => {
			const held = (await every(tx, ownedBy({ kind: "agent", session }))).find(({ paused }) => isHeld(paused));
			if (held !== undefined) throw heldBack(held);
		};
		/** Has `row` listen from `now` on: `there` is known. */
		const listen = (tx: Tx, automation: AutomationId, there: readonly string[] | undefined, now: EpochMs) => {
			if (there === undefined) throw NOT_READ();
			tx.put(listening, { automation, since: now, seen: [...there], waiting: [] });
		};
		/** When a run of `automation` may start for what happened on GitHub: 15 minutes after its last one. */
		const soonest = async (tx: Tx, automation: AutomationId, now: EpochMs): Promise<EpochMs> => {
			const last = await lastOf(tx, automation);
			// Later than now: the clock went back.
			return last === null ? now : epochOf(Math.max(now, Math.min(last.at, now) + APART));
		};
		const set = async (tx: Tx, row: AutomationRecord, fields: Partial<AutomationRecord>) => {
			tx.update(automations, { automation: row.automation }, fields);
			return { ...row, ...fields };
		};
		/** Stores a run of `row`, and drops the oldest past those kept. */
		const claim = async (
			tx: Tx,
			row: AutomationRecord,
			cause: RunRecord["cause"],
			dueAt: EpochMs,
			now: EpochMs,
			events?: readonly Happened[],
		) => {
			const kept = (await tx.page(runs, runsOf(row.automation), PAGE)).items;
			for (const old of kept.slice(RUNS_KEPT - 1)) if (!old.open) tx.delete(runs, { run: old.run });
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
				checkedAt: 0,
				output: "",
				isCut: false,
				checks: 0,
				...(row.command === undefined ? {} : { command: row.command }),
				...(events === undefined || events.length === 0 ? {} : { events: [...events] }),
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
			for (const { run } of (await tx.page(runs, runsOf(automation), PAGE)).items) tx.delete(runs, { run });
			tx.delete(automations, { automation });
			tx.delete(listening, { automation });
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

		/** Those that wait for GitHub and aren't paused, whether a run of theirs is due or not. */
		const listeners = async (tx: Tx): Promise<AutomationRecord[]> => {
			const found: AutomationRecord[] = [];
			let after: string | undefined;
			do {
				const page = await tx.page(
					listening,
					query(Listening).orderBy((row) => row.automation, "asc"),
					PAGE,
					after === undefined ? {} : { after },
				);
				for (const { automation } of page.items) {
					const row = await tx.get(automations, { automation });
					if (row?.paused === "") found.push(automationOf(row));
				}
				after = page.next;
			} while (after !== undefined);
			return found;
		};
		/** Takes what waits for `row`'s next run; `known`: with the rest of what it knows. */
		const takeWaiting = async (tx: Tx, automation: AutomationId, now: EpochMs) => {
			const known = await tx.get(listening, { automation });
			if (known === undefined) return undefined;
			if (known.waiting.length > 0) tx.update(listening, { automation }, { waiting: [] });
			return { since: known.since, events: stillNews(known.waiting, now) };
		};

		/** The sessions an automation is to wake again. */
		const toWake = async (tx: Tx): Promise<Set<SessionId>> => {
			// Index `by_due`: all that are to run again.
			const again = await every(
				tx,
				query(Automations)
					.where((row) => and(eq(row.paused, ""), gt(row.nextAt, epochOf(NEVER))))
					.orderBy((row) => row.nextAt, "asc"),
			);
			again.push(...(await listeners(tx)));
			return new Set(again.flatMap(({ target }) => (target.kind === "session" ? [target.session] : [])));
		};

		/** Claims a run for what waits from GitHub; none while one is under way, too soon, or when all of it is too old. */
		const claimOnGitHub = async (tx: Tx, row: AutomationRecord, isBusy: boolean, now: EpochMs) => {
			const { automation } = row;
			const next = (nextAt: EpochMs) => tx.update(automations, { automation }, { nextAt });
			// Its end sets the next.
			if (isBusy) return void next(epochOf(NEVER));
			const at = await soonest(tx, automation, now);
			if (at > now) return void next(at);
			next(epochOf(NEVER));
			const taken = await takeWaiting(tx, automation, now);
			if (taken === undefined || taken.events.length === 0) return undefined;
			const day = Math.max(taken.since, now - DAY);
			const before = (await tx.page(runs, runsOf(automation), PAGE)).items.filter(
				(run) => run.cause === "github" && run.at > day,
			).length;
			// The last one of a day goes, and says so (`isLastOfDay`).
			if (before + 1 >= GITHUB_RUNS_MAX) tx.update(automations, { automation }, { paused: "often" });
			return claim(tx, row, "github", row.nextAt, now, taken.events);
		};

		return {
			revision: self.derive([revision], ([now]) => now),
			nextDue: self.derive([due], ([rows]) => rows[0]?.nextAt ?? epochOf(NEVER)),
			get: ({ automation }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(automations, { automation });
					return row === undefined ? null : automationOf(row);
				}, ctx),
			ofOwner: ({ owner }, ctx) => self.tx((tx) => every(tx, ownedBy(owner)), ctx),
			ofAgents: (_args, ctx) => self.tx((tx) => every(tx, ownedBy({ kind: "person", person: NO_PERSON })), ctx),
			add: ({ owner, now, request, maker, there, ...draft }, ctx) =>
				write(async (tx) => {
					if (request !== "") {
						// Index `by_request`: one proposal makes one automation.
						const asked = query(Automations)
							.where((row) => eq(row.request, request))
							.orderBy((row) => row.madeAt, "asc");
						const [before] = (await tx.page(automations, asked, 1)).items;
						if (before !== undefined) {
							if (owner.kind === "person" && before.person === owner.person) return automationOf(before);
							throw invalid("args", "automations: somebody else already approved this proposal", {
								message: messages.message("approvedByOther"),
							});
						}
					}
					if (owner.kind === "agent") {
						await checkHeld(tx, owner.session);
						if ((await every(tx, ownedBy(owner))).length >= SESSION_MAX) throw tooMany(SESSION_MAX);
					}
					const person = owner.kind === "person" ? owner.person : maker;
					// Index `by_maker`.
					const inTheirs = query(Automations)
						.where((row) => eq(row.maker, person))
						.orderBy((row) => row.madeAt, "asc");
					const theirs =
						(await every(tx, ownedBy({ kind: "person", person }))).length + (await every(tx, inTheirs)).length;
					if (theirs >= PERSON_MAX) throw tooMany(PERSON_MAX);
					const row: AutomationRecord = {
						...draft,
						automation: uuidv7() as AutomationId,
						person: owner.kind === "person" ? owner.person : NO_PERSON,
						session: owner.kind === "agent" ? owner.session : NO_SESSION,
						maker: owner.kind === "agent" ? maker : NO_PERSON,
						nextAt: epochOf(firstTime(draft.when as When, now)),
						paused: "",
						failures: 0,
						request,
						madeAt: now,
						print: "",
						misses: 0,
					};
					tx.put(automations, row);
					if (row.when.kind === "github") listen(tx, row.automation, there, now);
					return row;
				}, ctx),
			change: ({ automation, by, now, there, command, ...changes }, ctx) =>
				write(async (tx) => {
					const row = await found(tx, automation);
					if (by === "agent") await checkHeld(tx, row.session);
					const { when } = changes;
					// The same time given again keeps the next run as it is.
					const moved = when !== undefined && !isSame(when, row.when);
					if (moved && row.when.kind === "github") tx.delete(listening, { automation });
					if (moved && when.kind === "github") listen(tx, automation, there, now);
					// Another command, or the same elsewhere, has printed nothing yet.
					const other = command !== undefined && !isSame(command, row.command ?? null);
					return set(tx, row, {
						...changes,
						...(other ? { command: command ?? undefined, print: "", misses: 0 } : {}),
						...(moved ? { nextAt: epochOf(firstTime(when as When, now)) } : {}),
					});
				}, ctx),
			pause: ({ automation, by }, ctx) =>
				write(async (tx) => {
					const row = await found(tx, automation);
					if (by === "agent" && row.paused !== "") return row;
					return set(tx, row, { paused: by });
				}, ctx),
			resume: ({ automation, by, now, there }, ctx) =>
				write(async (tx) => {
					const row = await found(tx, automation);
					if (by === "agent") {
						await checkHeld(tx, row.session);
						if (row.paused !== "" && row.paused !== "agent") throw heldBack(row);
					}
					const when = row.when as When;
					// What came due while it was paused is not made up for.
					if (when.kind === "github") listen(tx, automation, there, now);
					const nextAt = when.kind === "once" ? firstTime(when, now) : nextTime(when, row.nextAt, now);
					return set(tx, row, { paused: "", failures: 0, misses: 0, nextAt: epochOf(nextAt) });
				}, ctx),
			remove: ({ automation, by }, ctx) =>
				write(async (tx) => {
					if (by === "agent") {
						const row = await found(tx, automation);
						if (isHeld(row.paused)) throw heldBack(row);
					}
					await removeWith(tx, automation);
					return null;
				}, ctx),
			halt: ({ automation, why }, ctx) =>
				write(async (tx) => {
					const row = await tx.get(automations, { automation });
					if (row?.paused === "") tx.update(automations, { automation }, { paused: why });
					return null;
				}, ctx),
			listening: (_args, ctx) => self.tx(listeners, ctx),
			looked: async ({ automation, want, looked }, ctx) => {
				const now = epochNow();
				const changed = await self.tx(async (tx) => {
					const row = await tx.get(automations, { automation });
					const known = await tx.get(listening, { automation });
					// Paused, removed or set to something else while GitHub was read.
					if (row === undefined || known === undefined || row.paused !== "") return false;
					if (!isSame(row.when, { kind: "github", ...want })) return false;
					const next = heard(known as Known, looked.happened, now);
					const { trouble } = looked;
					const gone = trouble?.kind === "gone";
					const waits = !isSame(next.waiting, known.waiting);
					const tells = !isSame(trouble, known.trouble ?? null);
					if (!waits && !tells && !gone && isSame(next.seen, known.seen)) return false;
					const { since } = known;
					tx.put(listening, {
						automation,
						since,
						seen: [...next.seen],
						waiting: [...next.waiting],
						...(trouble === null ? {} : { trouble }),
					});
					if (gone) tx.update(automations, { automation }, { paused: "repoGone" });
					// While a run goes on, its end sets the next.
					else if (next.waiting.length > 0 && row.nextAt === NEVER && (await openOf(tx, automation)).length === 0)
						tx.update(automations, { automation }, { nextAt: await soonest(tx, automation, now) });
					return waits || tells || gone;
				}, ctx);
				if (changed) revision.set(revision.value + 1);
				return null;
			},
			troubleOf: ({ automation }, ctx) =>
				self.tx(async (tx) => (await tx.get(listening, { automation }))?.trouble ?? null, ctx),
			born: ({ session }, ctx) => self.tx(async (tx) => (await tx.get(sessions, { session }))?.born === true, ctx),
			run: ({ run }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(runs, { run });
					return row === undefined ? null : runOf(row);
				}, ctx),
			runsOf: ({ automation }, ctx) =>
				self.tx(async (tx) => (await tx.page(runs, runsOf(automation), RUNS_KEPT)).items.map(runOf), ctx),
			last: ({ automation }, ctx) => self.tx((tx) => lastOf(tx, automation), ctx),
			underWay: ({ automation }, ctx) => self.tx((tx) => openOf(tx, automation), ctx),
			open: (_args, ctx) =>
				self.tx(async (tx) => {
					const found: RunRecord[] = [];
					let after: string | undefined;
					do {
						const page = await tx.page(runs, openRuns, PAGE, after === undefined ? {} : { after });
						found.push(...page.items.map(runOf));
						after = page.next;
					} while (after !== undefined);
					return found;
				}, ctx),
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
						// Those past it are due still, and claimed right after.
						PAGE,
					);
					for (const row of page.items.map(automationOf)) {
						const [under] = await openOf(tx, row.automation);
						const when = row.when as When;
						if (when.kind === "github") {
							const run = await claimOnGitHub(tx, row, under !== undefined, now);
							if (run !== undefined) claimed.push(run);
							continue;
						}
						if (under === undefined && row.person === NO_PERSON) {
							// An agent's own runs stay apart, whichever of its automations they are: this one is put off. Known by the
							// session, so changing, removing and making them anew changes nothing.
							const known = await tx.get(sessions, { session: row.session });
							// Later than now: the clock went back.
							const woken = Math.min(known?.wokenAt ?? 0, now);
							if (woken !== 0 && woken + APART > now) {
								tx.update(automations, { automation: row.automation }, { nextAt: epochOf(woken + APART) });
								if (known!.wokenAt > now) tx.update(sessions, { session: row.session }, { wokenAt: now });
								continue;
							}
							tx.put(sessions, { session: row.session, born: known?.born ?? false, wokenAt: now });
						}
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
					if ((await openOf(tx, automation)).length > 0)
						throw invalid("args", "automations: a run of it is still under way", {
							message: messages.message("underWay"),
						});
					// What waits is told now, not once more a little later.
					const taken = await takeWaiting(tx, automation, now);
					if (taken !== undefined) tx.update(automations, { automation }, { nextAt: epochOf(NEVER) });
					return claim(tx, row, "hand", now, now, taken?.events);
				}, ctx),
			checking: ({ run, now }, ctx) =>
				write(async (tx) => {
					const row = await tx.get(runs, { run });
					if (row?.open !== true || row.state !== "claimed") return false;
					tx.update(runs, { run }, { state: "checking", checkedAt: now });
					return true;
				}, ctx),
			checked: ({ run, result, output, now }, ctx) =>
				write(async (tx) => {
					const found = await tx.get(runs, { run });
					if (found?.open !== true || found.command === undefined) return false;
					const row = runOf(found);
					const { command, automation } = found;
					const of = await tx.get(automations, { automation });
					// Changed meanwhile, what it printed is not compared with, nor kept for, the new one.
					const isNow = of !== undefined && isSame(of.command, command);
					// Paused while it ran: its agent isn't started, and the difference isn't lost.
					if (of !== undefined && of.paused !== "" && row.cause === "time") {
						tx.update(runs, { run }, { open: false, state: "stopped", endedAt: now, result });
						return false;
					}
					const goes = isReason(command, { kind: "ran", result, output }, isNow ? of.print : "");
					if (of !== undefined) {
						const learns = isNow && command.wakes === "differs" && !result.timedOut;
						tx.update(automations, { automation }, { misses: 0, ...(learns ? { print: printOf(output) } : {}) });
					}
					if (goes) {
						const { text, isCut } = endOf(output);
						tx.update(runs, { run }, { state: "claimed", result, output: text, isCut });
						return true;
					}
					const near = (await tx.page(runs, runsOf(automation), 2)).items.map(runOf);
					const before = near.find((each) => each.run !== run);
					if (before?.state === "quiet") {
						const { checks, skipped } = before;
						const more = { checks: checks + 1, skipped: skipped + row.skipped, endedAt: now, result };
						tx.update(runs, { run: before.run }, more);
						tx.delete(runs, { run });
					} else tx.update(runs, { run }, { open: false, state: "quiet", checks: 1, endedAt: now, result });
					return false;
				}, ctx),
			missed: ({ run, why, detail, now }, ctx) =>
				write(async (tx) => {
					const row = await tx.get(runs, { run });
					if (row?.open !== true) return null;
					tx.update(runs, { run }, { open: false, state: "failed", why, detail, endedAt: now });
					const { automation } = row;
					const of = await tx.get(automations, { automation });
					if (of === undefined) return null;
					const misses = of.misses + 1;
					const paused = of.paused === "" && misses >= CHECKS_MAX ? "checks" : of.paused;
					tx.update(automations, { automation }, { misses, paused });
					return null;
				}, ctx),
			making: ({ run, now, max }, ctx) =>
				write(async (tx) => {
					const row = await tx.get(runs, { run });
					// Stopped, or its automation removed, while its rights were looked at.
					if (row?.open !== true) return false;
					// Index `by_person`.
					const of = query(Starts)
						.where((each) => eq(each.person, row.person))
						.orderBy((each) => each.at, "asc");
					const day = (await tx.page(starts, of, PAGE)).items;
					const counted = day.filter(({ at }) => at > now - DAY);
					if (counted.length >= max) return false;
					for (const old of day) if (!counted.includes(old)) tx.delete(starts, { run: old.run });
					tx.put(starts, { run, person: row.person, at: now });
					tx.update(runs, { run }, { state: "making", newAt: now });
					return true;
				}, ctx),
			sending: ({ run, session, conversation, born, now }, ctx) =>
				write(async (tx) => {
					const row = await tx.get(runs, { run });
					// Said of a session it made also when it was stopped meanwhile.
					if (born) tx.put(sessions, { session, born, wokenAt: epochOf(0) });
					if (row?.open === true)
						tx.update(runs, { run }, { state: "sending", session, conversation, sentAt: now });
					return null;
				}, ctx),
			// Told: what its command printed is kept no longer.
			going: ({ run, ...now }, ctx) => onOpen(run, { ...now, output: "", isCut: false }, ctx),
			end: ({ run, pause, now, ...end }, ctx) =>
				write(async (tx) => {
					const row = await tx.get(runs, { run });
					if (row === undefined || !row.open) return null;
					const of = await tx.get(automations, { automation: row.automation });
					// Only a session it made itself, and only one that came to its end.
					const due =
						end.state === "done" && row.target.kind === "new" && row.session !== "" && of?.archive === true;
					const over = { open: false, endedAt: now, output: "", isCut: false, tidy: due ? "due" : "" } as const;
					tx.update(runs, { run }, { ...end, ...over });
					if (of === undefined) return null;
					const failures = end.state === "failed" ? of.failures + 1 : end.state === "done" ? 0 : of.failures;
					const why = pause !== "" ? pause : failures >= FAILURES_MAX ? "failures" : "";
					// Paused already, it keeps its reason.
					const paused = of.paused === "" ? why : of.paused;
					const waits = (await tx.get(listening, { automation: row.automation }))?.waiting.length ?? 0;
					const nextAt = waits > 0 && paused === "" ? { nextAt: await soonest(tx, row.automation, now) } : {};
					tx.update(automations, { automation: row.automation }, { failures, paused, ...nextAt });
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
						for (const { run } of (await tx.page(runs, of, PAGE)).items) found.push(run);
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
			wakes: ({ session }, ctx) => self.tx(async (tx) => (await toWake(tx)).has(session), ctx),
			woken: ({ sessions }, ctx) =>
				self.tx(async (tx) => {
					const woken = await toWake(tx);
					for (const { session } of (await tx.page(runs, openRuns, PAGE)).items) woken.add(session);
					return sessions.filter((session) => woken.has(session));
				}, ctx),
			forgetSession: ({ session }, ctx) =>
				write(async (tx) => {
					tx.delete(sessions, { session });
					for (const { automation } of await every(tx, ownedBy({ kind: "agent", session })))
						await removeWith(tx, automation);
					// Index `by_session`: a run keeps its place in the history, without its session.
					const of = await tx.page(
						runs,
						query(Runs)
							.where((row) => eq(row.session, session))
							.orderBy((row) => row.at, "asc"),
						PAGE,
					);
					for (const { run } of of.items) tx.update(runs, { run }, { session: NO_SESSION, answer: "" });
					return null;
				}, ctx),
			forgetPersons: ({ persons }, ctx) =>
				write(async (tx) => {
					for (const person of persons) {
						const of = query(Starts)
							.where((row) => eq(row.person, person))
							.orderBy((row) => row.at, "asc");
						for (const { run } of (await tx.page(starts, of, PAGE)).items) tx.delete(starts, { run });
						for (const { automation } of await every(tx, ownedBy({ kind: "person", person })))
							await removeWith(tx, automation);
					}
					return null;
				}, ctx),
		};
	});
}

/** Whether two values are the same as JSON, in whatever order their fields stand. */
export const isSame = (a: unknown, b: unknown): boolean => sorted(a) === sorted(b);
const sorted = (value: unknown): string =>
	JSON.stringify(value, (_key, each: unknown) =>
		typeof each === "object" && each !== null && !Array.isArray(each)
			? Object.fromEntries(Object.entries(each).sort(([a], [b]) => (a < b ? -1 : 1)))
			: each,
	);

/** Paused by a person or by what bounds it: its agents may not undo that. */
const isHeld = (paused: Paused) => paused === "person" || paused === "failures";

function heldBack({ name, paused }: AutomationRecord) {
	const why = paused === "person" ? "a person paused it" : `it was paused (${paused})`;
	return invalid(
		"args",
		`automations: ${JSON.stringify(name)} stands still in this session: ${why}. Only a person resumes or removes ` +
			"it, on their page My automations. Until then you may set, change or resume nothing here. Ask them.",
	);
}

const tooMany = (max: number) =>
	invalid("args", `automations: ${max} automations is the most there may be here: remove one first`, {
		message: messages.message("tooMany", max),
	});

/** The refusal of an automation that isn't there, or isn't the caller's: the same, so nobody learns of another's. */
export function noAutomation(automation: AutomationId) {
	return invalid("args", `automations: there is no automation ${automation} here`, {
		message: messages.message("noAutomation"),
	});
}

/** Whom `row` acts for. */
export const ownerOf = ({ person, session }: Pick<AutomationRecord, "person" | "session">): Owner =>
	person === "" ? { kind: "agent", session } : { kind: "person", person };
