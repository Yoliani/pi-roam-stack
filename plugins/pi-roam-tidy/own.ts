// What the plugin's facets share: a session as the lists show it, an archive as the history does, a person's rule, and
// the objects that give them: a person's (`Mine`), a session's agents' (`AgentTidy`) and the last look at a session on
// its own worker (`LastLook`).

import {
	arr,
	bool,
	EpochMs,
	int,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	Session,
	SessionId,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { tidyPlugin } from "./plugin.ts";
import { Reason } from "./reasons.ts";

/** The most sessions one press archives, and the most a list shows. */
export const MANY = 500;
/** The most an agent proposes at once. */
export const PROPOSED_MAX = 50;
/** The archives kept in each person's history. */
export const HISTORY_KEPT = 1_000;
export const DAYS_MAX = 365;
export const DAYS_USUAL = 7;

export const Batch = str({ min: 1, max: 200 });

/** Which sessions a list is of: all the person has, those below a place, or these. */
export const Scope = union([
	obj({ kind: lit("all") }),
	obj({ kind: lit("place"), place: WorkspaceId }),
	obj({ kind: lit("sessions"), sessions: arr(SessionId, { max: MANY }) }),
]);
export type Scope = Static<typeof Scope>;

/** A session as a list shows it; `why`: nothing in it, it is simply finished. */
export const Row = obj({
	session: SessionId,
	name: str(),
	place: WorkspaceId,
	touchedAt: EpochMs,
	why: arr(Reason),
	/** Of one snoozed: when it comes back, `0` once it needs the person; left out, unknown. */
	until: opt(int()),
});
export type Row = Static<typeof Row>;

/** Who had a session archived: the person from a list, their rule, or they on an agent's proposal. */
export const By = oneOf("hand", "rule", "agent");
export type By = Static<typeof By>;

/** An archive as its history shows it. `restoredAt` `0`: it is archived still. */
export const Done = obj({
	session: SessionId,
	name: str(),
	/** The place it stood in. */
	place: WorkspaceId,
	at: EpochMs,
	by: By,
	batch: str(),
	/** For how long nothing was new in it then, in ms. */
	idle: int(),
	restoredAt: EpochMs,
});
export type Done = Static<typeof Done>;

/** Days without anything new, and where: `null`, everywhere the person has sessions. */
export const RuleTerms = obj({
	days: int({ min: 1, max: DAYS_MAX }),
	places: union([arr(WorkspaceId, { min: 1, max: 200 }), nul()]),
});
export type RuleTerms = Static<typeof RuleTerms>;

/** A person's rule, and what its last look did (`lookedAt` `0`: none yet). */
export const Rule = obj({
	on: bool(),
	days: int(),
	places: union([arr(WorkspaceId), nul()]),
	lookedAt: EpochMs,
	archived: int(),
	/** Why a whole look archived nothing: `""`, `unsure` (what wakes sessions can't be known), `snoozes` (what is snoozed can't), `failed`. */
	trouble: oneOf("", "unsure", "snoozes", "failed"),
});
export type Rule = Static<typeof Rule>;

/** What is being archived for the person now, or was last: `left` stayed, each for what was found right before. */
export const Job = obj({
	batch: str(),
	total: int(),
	looked: int(),
	archived: int(),
	left: arr(obj({ session: SessionId, name: str(), why: arr(Reason), failed: bool() })),
	over: bool(),
});
export type Job = Static<typeof Job>;

/** A session to archive, with the reasons its person saw and ticked it all the same. */
export const Pick = obj({ session: SessionId, accepted: arr(Reason) });
export type Pick = Static<typeof Pick>;

/**
 * What the person who holds it archived, and their rule. `revision` moves with every change of either; the lists are read
 * again then. Every call acts as that person.
 */
export const Mine = tidyPlugin.remote("mine", {
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: str() }),
	state: { revision: int(), job: union([Job, nul()]) },
	methods: {
		/** The sessions of `scope`, the one longest at rest first; `unsure`: plugins that don't say what they wake. */
		look: method(obj({ scope: Scope }), obj({ rows: arr(Row), more: bool(), unsure: arr(str()) })),
		/** Archives these one after the other, in the background: `job` says how far it is. */
		archive: method(
			obj({ batch: Batch, by: oneOf("hand", "agent"), picks: arr(Pick, { min: 1, max: MANY }) }),
			obj({ started: bool() }),
		),
		/** Restores what of `batch`, or which of `sessions`, is still archived. */
		restore: method(
			union([
				obj({ kind: lit("batch"), batch: Batch }),
				obj({ kind: lit("sessions"), sessions: arr(SessionId, { min: 1, max: MANY }) }),
			]),
			obj({ restored: arr(SessionId), refused: int() }),
		),
		/** The newest archives, and how many stand archived; `batch`: that one's alone. */
		history: method(
			obj({ limit: int({ min: 1, max: MANY }), archived: bool(), batch: union([Batch, nul()]) }),
			obj({ rows: arr(Done), more: bool(), count: int() }),
		),
		rule: method(obj({}), Rule),
		/** What a rule of these terms would archive now, and what it leaves and why. */
		preview: method(RuleTerms, obj({ rows: arr(Row), left: arr(Row), unsure: arr(str()) })),
		turnOn: method(RuleTerms),
		turnOff: method(obj({})),
	},
});

/** A session as an agent reads it. */
export const AgentRow = obj({
	session: SessionId,
	name: str(),
	place: WorkspaceId,
	placeName: str(),
	lastActive: str(),
	idleDays: int(),
	why: arr(Reason),
});
export type AgentRow = Static<typeof AgentRow>;

/** For a session's own agents: which sessions look finished, as far as their role lets them read. */
export const AgentTidy = tidyPlugin.remote("agents", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: {},
	methods: {
		list: method(
			obj({ place: union([WorkspaceId, nul()]), idleDays: int({ min: 0, max: DAYS_MAX }) }),
			obj({ sessions: arr(AgentRow), more: bool() }),
		),
		/** Refuses what the agents can't see, their own session among them. */
		check: method(obj({ sessions: arr(SessionId, { min: 1, max: PROPOSED_MAX }) })),
	},
});

/** The last look at a session, on its worker, for the server alone: what its transcript and tasks say, and where it works. */
export const LastLook = tidyPlugin.remote("last-look", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: { look: method(obj({}), obj({ why: arr(Reason), machines: arr(str()) })) },
});
