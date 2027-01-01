// What a council is, for every facet: a thing in a place, whom that place is shared with, that keeps who sits in it and
// its discussions. Data only.

import {
	arr,
	type Brand,
	bool,
	defineSummary,
	EpochMs,
	editor,
	epochOf,
	type IdOf,
	int,
	KindName,
	lit,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	participant,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { councilPlugin } from "./plugin.ts";

export const MEMBERS_MIN = 2;
export const MEMBERS_MAX = 6;
export const ROUNDS_MAX = 3;
export const QUESTION_MAX = 4_000;
export const MATERIAL_MAX = 100_000;
/** How many discussions may be under way at once, in the whole Pi. */
export const RUNNING_MAX = 3;
/** The minutes a member may take for an answer, as the form offers them. */
export const WAITS = [2, 5, 10, 20] as const;

/** A seat: its model with its thinking level, and what it looks at, in a person's words. */
export const Seat = obj({ model: ModelChoice, role: str({ max: 500 }) });
export type Seat = Static<typeof Seat>;

/** Who sums up: a member, by its number from 0, or another model. */
export const Chair = union([
	obj({ kind: lit("member"), member: int({ min: 0, max: MEMBERS_MAX - 1 }) }),
	obj({ kind: lit("model"), model: ModelChoice }),
]);
export type Chair = Static<typeof Chair>;

export const Setup = obj({
	members: arr(Seat, { min: MEMBERS_MIN, max: MEMBERS_MAX }),
	chair: Chair,
	rounds: int({ min: 1, max: ROUNDS_MAX }),
	/** The longest an answer may take. */
	waitSeconds: int({ min: 1, max: 3_600 }),
});
export type Setup = Static<typeof Setup>;

/** Dollars for a million tokens in and out; `null`: on a plan, or not known. */
export const Price = union([obj({ input: num(), output: num() }), nul()]);
export type Price = Static<typeof Price>;

/** Who sat where, as it was when the question was asked. */
const SAT = {
	model: ModelChoice,
	/** The model's name, its provider's, and the provider's kind, which has the logo. */
	name: str(),
	provider: str(),
	kind: KindName,
	role: str(),
};
export const Member = obj(SAT);
export type Member = Static<typeof Member>;

/** A seat's model as Pi knows it now. `there`: the council's place offers it, for text alone. */
export const Look = obj({ name: str(), provider: str(), kind: KindName, there: bool(), price: Price });
export type Look = Static<typeof Look>;

export type DiscussionId = Brand<string, "edgardo.council.discussion">;
export const DiscussionId = str<DiscussionId>();

/** Why a call brought nothing: it took too long, said nothing, or failed. */
export const Why = oneOf("", "slow", "empty", "error");
export type Why = Static<typeof Why>;

const CALLED = {
	state: oneOf("asking", "done", "failed"),
	why: Why,
	/** The provider's words, when it failed. */
	detail: str(),
	/** Its answer was longer than kept. */
	cut: bool(),
	/** In dollars; 0: none, or not known. */
	cost: num(),
};

/** What member `member` said in round `round`, from 1. */
export const Answer = obj({
	...CALLED,
	member: int(),
	round: int(),
	/** Its answer in a sentence. */
	position: str(),
	/** Whether reading the others changed its mind, and why; `""`: the first round, or it didn't say. */
	change: oneOf("", "no", "partly", "yes"),
	reason: str(),
	text: str(),
});
export type Answer = Static<typeof Answer>;

export const Outcome = obj({ ...CALLED, answer: str(), agreed: str(), disputed: str(), settle: str() });
export type Outcome = Static<typeof Outcome>;

/** Where a question stands. `interrupted`: Pi stopped in the middle; nothing goes on by itself. */
export const TurnState = oneOf("running", "done", "stopped", "failed", "interrupted");
export type TurnState = Static<typeof TurnState>;

/** One question with all that came of it. */
export const Turn = obj({
	turn: int(),
	question: str(),
	material: str(),
	rounds: int(),
	waitSeconds: int(),
	members: arr(Member),
	/** Who sums up; `member`: which of the members it is, or -1. */
	chair: obj({ ...SAT, member: int() }),
	answers: arr(Answer),
	outcome: union([Outcome, nul()]),
	state: TurnState,
	/** Why it failed: fewer than two answers, no summary, or no way to call the models (`detail`). */
	why: oneOf("", "tooFew", "chair", "room"),
	detail: str(),
	byAgent: bool(),
	/** What calls cost whose answer was thrown away to ask again, in dollars. */
	spentBefore: num(),
	at: EpochMs,
	endedAt: EpochMs,
});
export type Turn = Static<typeof Turn>;

export const DiscussionRow = obj({
	discussion: DiscussionId,
	title: str(),
	turns: int(),
	state: TurnState,
	at: EpochMs,
});
export type DiscussionRow = Static<typeof DiscussionRow>;

/** A question to put: its rounds as the council has them when left out. */
const ASK = {
	question: str({ min: 1, max: QUESTION_MAX }),
	material: opt(str({ max: MATERIAL_MAX })),
	rounds: opt(int({ min: 1, max: ROUNDS_MAX })),
};

const At = obj({ discussion: DiscussionId });

/**
 * What every list shows of a council: when its newest outcome was finished, by the server's clock; 0: it has none.
 * Anyone who sees the council's row sees it, so nothing else is in it.
 */
export const CouncilSummary = defineSummary({
	version: 1,
	schema: obj({ answeredAt: int<EpochMs>({ min: 0 }) }),
	fields: ["answeredAt"],
});

/**
 * A person's read mark on a council: the `answeredAt` of the newest outcome its page has shown them. Below the summary's
 * `answeredAt` the council has a new answer for them; none stored never does. It only rises. Somebody who asks and has
 * read none yet gets `ASKED`, which is before every answer.
 */
export const ReadAt = councilPlugin.mark("read-at", int<EpochMs>({ min: 0 }), epochOf(0), { rises: true });
export const ASKED = epochOf(1);

export const CouncilKind = councilPlugin.thing("council", {
	version: 1,
	// Its calls are made from a session beside it, so it lives where sessions can be made, never in one.
	appliesOnlyBelow: true,
	summary: CouncilSummary,
	make: { atLeast: editor, for: "people" },
	state: {
		setup: Setup,
		/** Grows with every change of its discussions: then a reader asks again. */
		revision: int(),
	},
	methods: {
		look: method(obj({}), obj({ members: arr(Look), chair: Look })),
		discussions: method(obj({}), obj({ rows: arr(DiscussionRow) })),
		discussion: method(At, obj({ title: str(), turns: arr(Turn) })),
		/** Puts a question: a new discussion, or a follow-up in `discussion`. */
		put: method(obj({ ...ASK, discussion: opt(DiscussionId) }), At),
		stop: method(At),
		/** Makes the calls its last question still lacks; `member`: asks that one again, who failed. */
		resume: method(obj({ discussion: DiscussionId, member: opt(int({ min: 0, max: MEMBERS_MAX - 1 })) })),
		set: method(Setup, Setup),
		remove: method(At),
	},
	ticks: {
		read: {
			label: messages.message("tickRead"),
			gives: ["setup", "revision", "look", "discussions", "discussion"],
			atLeast: viewer,
		},
		ask: { label: messages.message("tickAsk"), gives: ["read", "put", "stop", "resume"], atLeast: participant },
		edit: { label: messages.message("tickEdit"), for: "people", gives: ["read", "set", "remove"], atLeast: editor },
	},
	input: Setup,
});

export type CouncilId = IdOf<typeof CouncilKind>;
export const CouncilId = str<CouncilId>();

/** The council's own view. */
export const CouncilView = councilPlugin.view("council");

/**
 * Model providers whose models can't be asked for text alone. Antigravity runs a loop of its own for each request, in
 * which its web search and the commands a person allowed in its settings work, whatever Pi says. The agent harnesses are
 * whole agents, which work in a session only.
 */
const WITH_TOOLS: readonly string[] = ["edgardo.antigravity.provider", "edgardo.harnesses.provider"];

/** Whether models of provider kind `kind` may sit in a council: only those that get text and nothing else. */
export const isTextOnly = (kind: string): boolean => !WITH_TOOLS.includes(kind);

/** A member's letter, which stands for it before the others and in the outcome. */
export const letterOf = (member: number): string => String.fromCharCode(65 + member);
