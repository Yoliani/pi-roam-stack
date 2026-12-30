// One row per captain, keyed by its place: its crew thing, what its make was given, its chat once made, its line and its
// crew limit. One per session a captain started: its role and when it was started. And one per report kept while its
// captain's chat is away (`held.ts`).

import {
	and,
	arr,
	bool,
	type ColumnsOf,
	EpochMs,
	eq,
	evolveTable,
	type FacetHost,
	forbidden,
	int,
	json,
	method,
	nul,
	num,
	obj,
	opt,
	type PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	type RowOf,
	SessionId,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { DocumentId } from "@earendil-works/pi-roam/v1/markdown-documents";
import { admits, BOARD, DAY, overlapsOf } from "./board.ts";
import {
	type AccessRole,
	AccessWish,
	type Changed,
	ClaimedFile,
	CrewId,
	DEFAULT_LIMIT,
	Files,
	Goal,
	GoalStatus,
	GoalStep,
	GoalTerms,
	Got,
	Post,
	PostKind,
	Progress,
	ProofLine,
	REST_AFTER,
	ReadTo,
	type Role,
	type StepKind,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { captainsPlugin } from "./plugin.ts";
import { type GoalNews, goalNews } from "./texts.ts";

/** A captain as stored; `name` is the one it was made with (`nameOf`: the one now), `session` is `""` until its chat is made, `greeted` whether its purpose reached that chat. */
export const CaptainRow = obj({
	captain: WorkspaceId,
	crew: CrewId,
	name: str(),
	purpose: str(),
	session: str<SessionId | "">(),
	files: union([Files, nul()]),
	greeted: bool(),
	about: str(),
	face: str(),
	crewLimit: int(),
	/** What its crew spent, in millionths of a dollar, and whether some of it used a model without a price. */
	spent: int(),
	unpriced: bool(),
	/** Its Decisions; `""` until they are made. */
	decisions: str<DocumentId | "">(),
	/** How long it is quiet before it starts fresh, in ms; 0: never. And whether it has its quiet turn for that now. */
	restAfter: int(),
	resting: bool(),
	/** The posts its crew may make in a day, 0: no board; its newest post, and how often anything of the board changed. */
	boardCap: int(),
	boardSeq: int(),
	boardTick: int(),
	/** What was said up to there is no news: the board was off since. */
	boardSince: int(),
});

/** A captain as stored (see `CaptainRow`). */
export type CaptainRow = Static<typeof CaptainRow>;

/** A session a captain started, as stored; `role` is `""` for none. */
export const StartedRow = obj({ session: SessionId, crew: CrewId, role: str<Role | "">(), startedAt: EpochMs });

/**
 * What waits to go to a captain, as stored: in the order of `seq`; `run` as its session names it, `name` that session's
 * then, `before` how many older than it were left out; `away`: the chat was away when it came; `urgent`: it doesn't
 * wait for others; `sending`: one of those on their way as one message, which stays the same message until it arrived.
 */
export const HeldRow = obj({
	captain: WorkspaceId,
	seq: int(),
	session: SessionId,
	run: str(),
	name: str(),
	text: str(),
	heldAt: EpochMs,
	before: int(),
	away: bool(),
	urgent: bool(),
	sending: bool(),
	/** `project`: of a session it follows, told only while it does. `goal`: the plugin's own. `board`: a post, no report. */
	from: str<"crew" | "goal" | "project" | "board">(),
});

/** What waits for a captain (see `HeldRow`). */
export type HeldRow = Static<typeof HeldRow>;

/**
 * A session in a person's project that a captain follows, as stored: by whose word (`""`: by its own role there), since when, and what the captain
 * was told of it last: up to which answer, and which activity of a run that broke.
 */
export const FollowedRow = obj({
	session: SessionId,
	crew: CrewId,
	captain: WorkspaceId,
	person: str<PersonId | "">(),
	at: EpochMs,
	answeredAt: EpochMs,
	endedAt: EpochMs,
});

/** A session a captain follows (see `FollowedRow`). */
export type FollowedRow = Static<typeof FollowedRow>;

/** A role as a person gave it: by both it is known again among Pi's. */
const GivenRole = obj({ role: str<AccessRole>(), person: str<PersonId>() });

/** A role as a person gave it (see `GivenRole`). */
export type GivenRole = Static<typeof GivenRole>;

/**
 * What a person allowed a captain at a place outside its own, as stored: the chat it was for, whether it is over
 * (`ended`: why, `""` while it is not) and since when either is so. The role itself is Pi's.
 */
export const AccessRow = obj({
	captain: WorkspaceId,
	place: WorkspaceId,
	crew: CrewId,
	session: SessionId,
	person: str<PersonId>(),
	role: str<AccessRole>(),
	/** While it is being changed to that: what may stand still, as it was given before. */
	had: arr(GivenRole),
	at: EpochMs,
	ended: str(),
	/** Whether, once it is over, the role is known to be gone; not while its place is archived, which would bring it back. */
	cleared: bool(),
});

/** What a person allowed a captain at a place (see `AccessRow`). */
export type AccessRow = Static<typeof AccessRow>;

/** What a person chose as they made a captain, until it is given. */
const WishRow = obj({ crew: CrewId, person: str<PersonId>(), access: AccessWish, at: EpochMs });

/**
 * A captain tagged in a chat, as stored: the entry that does it, by whom and when, how often it answered, and where that
 * stands: `sending`, `sent` to the captain, `told` there that no answer came yet, or `closed`.
 */
export const TagRow = obj({
	chat: SessionId,
	tag: int(),
	captain: WorkspaceId,
	person: str<PersonId>(),
	at: EpochMs,
	posts: int(),
	state: str<"sending" | "sent" | "told" | "closed">(),
});

/** A captain tagged in a chat (see `TagRow`). */
export type TagRow = Static<typeof TagRow>;

const TagKey = { chat: SessionId, tag: int(), captain: WorkspaceId };

/** How long a tag is remembered, in ms: longer than it is open. */
const TAGS_KEPT = 7 * 24 * 3_600_000;

/** The most sessions a captain follows; past that the oldest goes. */
export const FOLLOWED_MAX = 50;

/** The newest goals and the newest lines of their history the page and the captain see. */
export const GOALS_SHOWN = 20;
export const STEPS_SHOWN = 100;

/** The most lines of history kept for a captain. */
const STEPS_MAX = 1_000;

/** Dollars as the millionths they are stored in, which add up exactly. */
const millionths = (dollars: number): number => Math.round(dollars * 1_000_000);
const dollarsOf = (stored: number): number => stored / 1_000_000;

const Seen = { crew: CrewId, goal: int(), revision: int(), note: str(), at: EpochMs };

/** The most kept for a captain whose chat is away: so many, of so many characters together. Past either the oldest go. */
export const HELD_MAX = { reports: 50, characters: 200_000 } as const;

/**
 * How long a report waits for others to go with it, in ms: until none came for `quiet`, at most `most` after the
 * first. A failure or a question goes at once, with those before it.
 */
export const TOGETHER = { quiet: 2_000, most: 10_000 } as const;

/** The most characters that go to a captain as one message; one longer alone still goes. */
const MESSAGE_MAX = 100_000;

/** How many of a session's newest runs are remembered as reported: a delivery tried again tells each once. */
const REPORTED_MAX = 100;

/** A crew session's report of its run `run`, to be kept (see `HeldRow`). */
const Report = obj({
	captain: WorkspaceId,
	session: SessionId,
	run: str(),
	name: str(),
	text: str(),
	heldAt: EpochMs,
	away: bool(),
	urgent: bool(),
	/** Left out: `crew`. */
	from: opt(str<"crew" | "project">()),
});

/** What a crew session holds. */
export const ClaimRow = obj({
	session: SessionId,
	/** Its post, or 0 for one made while the board was full. */
	seq: int(),
	files: arr(ClaimedFile),
	at: EpochMs,
});
export type ClaimRow = Static<typeof ClaimRow>;

/** What a crew session got of the board; `apart`: a harness works in it, which the board doesn't reach. */
export const BoardReadRow = obj({
	session: SessionId,
	read: union([ReadTo, nul()]),
	posts: int(),
	characters: int(),
	apart: bool(),
});
export type BoardReadRow = Static<typeof BoardReadRow>;

/** What wakes the captain with a post: the words it reads, and whether its chat is away. */
const Wake = union([obj({ text: str(), name: str(), away: bool() }), nul()]);

/** The captains' rows and those of the sessions they started. It checks no caller: the crew thing's methods decide. */
export const CaptainStore = captainsPlugin.local("store", {
	version: 11,
	params: {},
	members: {
		captains: queries(CaptainRow, { ofCrew: obj({ crew: CrewId }) }),
		started: queries(StartedRow, { ofSession: obj({ session: SessionId }) }),
		of: method(obj({ captain: WorkspaceId }), union([CaptainRow, nul()])),
		add: method(obj({ captain: WorkspaceId, crew: CrewId, name: str(), purpose: str(), face: str() })),
		setMade: method(obj({ captain: WorkspaceId, session: SessionId, files: Files })),
		setDecisions: method(obj({ captain: WorkspaceId, decisions: DocumentId })),
		/** The captains made whole that have no Decisions yet. */
		withoutDecisions: method(obj({}), arr(WorkspaceId)),
		setGreeted: method(obj({ captain: WorkspaceId })),
		setFace: method(obj({ crew: CrewId, face: str() })),
		setRest: method(obj({ crew: CrewId, after: int() })),
		setResting: method(obj({ crew: CrewId, on: bool() })),
		setLimit: method(obj({ crew: CrewId, limit: int() })),
		setAbout: method(obj({ captain: WorkspaceId, about: str() })),
		remove: method(obj({ crew: CrewId })),
		addStarted: method(StartedRow),
		/** The rows of those of `sessions` that a captain started. */
		startedOf: method(obj({ sessions: arr(SessionId) }), arr(StartedRow)),
		dropStarted: method(obj({ session: SessionId })),
		/** What is stored of the sessions a crew's captain follows, the newest first; whether it holds is `follow.ts`'s. */
		followedOf: method(obj({ crew: CrewId }), arr(FollowedRow)),
		allFollowed: method(obj({}), arr(FollowedRow)),
		followedRow: method(obj({ session: SessionId }), union([FollowedRow, nul()])),
		/**
		 * Follows a session: by another captain before, it is this one's now; followed by this one already, it is by
		 * `person`'s word from now on, and what was told of it stays told.
		 */
		follow: method(FollowedRow),
		/**
		 * Ends that; without `told`, its reports that still wait go too. With `person`, only while it is by their word: a
		 * newer one stays.
		 */
		unfollow: method(obj({ session: SessionId, crew: CrewId, told: bool(), person: opt(str<PersonId | "">()) })),
		/** What was given and isn't known to be gone. */
		access: queries(AccessRow, { standing: obj({ crew: CrewId }) }),
		accessOf: method(obj({ captain: WorkspaceId }), arr(AccessRow)),
		/** The captains with access, or with some that ended and isn't known to be gone. */
		withAccess: method(obj({}), arr(WorkspaceId)),
		/** Stores what a person allows, one role at each place; what ended there before is forgotten. */
		allowAccess: method(
			obj({
				captain: WorkspaceId,
				crew: CrewId,
				session: SessionId,
				person: str<PersonId>(),
				role: str<AccessRole>(),
				places: arr(WorkspaceId),
				at: EpochMs,
			}),
		),
		/** Remembers which of the roles a row knows stands at `place`: the others are over. */
		knowAccess: method(obj({ captain: WorkspaceId, place: WorkspaceId, stands: GivenRole })),
		endAccess: method(obj({ captain: WorkspaceId, place: WorkspaceId, why: str(), at: EpochMs })),
		/** Remembers that the role of what ended at `place` is gone. */
		clearAccess: method(obj({ captain: WorkspaceId, place: WorkspaceId })),
		dropAccess: method(obj({ captain: WorkspaceId, place: WorkspaceId })),
		wish: method(WishRow),
		wishOf: method(obj({ crew: CrewId }), union([WishRow, nul()])),
		dropWish: method(obj({ crew: CrewId })),
		tag: method(obj(TagKey), union([TagRow, nul()])),
		/** The tags of a captain that aren't closed. */
		tagsOf: method(obj({ captain: WorkspaceId }), arr(TagRow)),
		/** Those on their way to their captains. */
		tagsSending: method(obj({}), arr(TagRow)),
		/** Stores a tag, and forgets that captain's old ones. */
		putTag: method(TagRow),
		/** It reached the captain, which may have answered already. */
		tagSent: method(obj(TagKey)),
		tagTold: method(obj(TagKey)),
		tagPosted: method(obj({ ...TagKey, over: bool() })),
		/** What the captain was told of a session it follows. */
		seen: method(obj({ session: SessionId, answeredAt: EpochMs, endedAt: EpochMs })),
		/** Keeps a report as the captain's newest, once per session and run, also after it was delivered. */
		hold: method(Report),
		/** Remembers run `run` as reported: it has no news for the captain. */
		skip: method(obj({ session: SessionId, run: str() })),
		/** The oldest report kept for a captain. */
		firstHeld: method(obj({ captain: WorkspaceId }), union([HeldRow, nul()])),
		/** How long, in ms, until what is kept for a captain is to go (see `TOGETHER`); `null`: nothing is. */
		dueIn: method(obj({ captain: WorkspaceId, now: EpochMs }), union([int(), nul()])),
		/** Those that go to a captain now as one message, the oldest first: the same ones until `sent`. */
		take: method(obj({ captain: WorkspaceId }), arr(HeldRow)),
		/** Those kept for a captain, the oldest first. */
		waiting: method(obj({ captain: WorkspaceId }), arr(HeldRow)),
		/** Forgets kept ones that are not on their way. */
		drop: method(obj({ captain: WorkspaceId, seqs: arr(int()) })),
		/** Forgets those `take` gave: they arrived. */
		sent: method(obj({ captain: WorkspaceId })),
		/** The captains that have reports kept. */
		heldFor: method(obj({}), arr(WorkspaceId)),
		goals: queries(Goal, { ofCrew: obj({ crew: CrewId }) }),
		steps: queries(GoalStep, { ofCrew: obj({ crew: CrewId }) }),
		/** The goal at work, or paused. */
		running: method(obj({ crew: CrewId }), union([Goal, nul()])),
		/** Stores a proposal, in place of one still open; the same call again changes nothing. */
		propose: method(obj({ crew: CrewId, terms: GoalTerms, call: str(), at: EpochMs }), int()),
		/** Records the captain's word on its goal at work, once per call. */
		progress: method(obj({ ...Progress, crew: CrewId, call: str(), at: EpochMs })),
		/**
		 * A person's yes to a proposal on `terms`, or their change of the goal at work, with its news for the captain. A
		 * crew size raised in it raises the crew limit; a goal approved ends the one at work.
		 */
		agree: method(obj({ ...Seen, terms: GoalTerms })),
		/** A person's decline, pause, resume or end, with its news for the captain. */
		settle: method(obj({ ...Seen, to: GoalStatus })),
		/** Counts what `session` spent since it last said so; `dollars` is all it ever spent. */
		addSpent: method(obj({ crew: CrewId, session: SessionId, dollars: num(), unpriced: bool() })),
		/** What is kept of the checks of a crew's sessions, the newest first. */
		proofs: queries(ProofLine, { ofCrew: obj({ crew: CrewId }) }),
		/** Keeps what `line` says of its session, unless what is kept was read further. */
		keepProof: method(obj({ crew: CrewId, line: ProofLine })),
		/** Forgets it: it can't be known now. */
		dropProof: method(obj({ session: SessionId })),
		/** Sets how many posts a crew may make in a day. On again, nobody gets what was said before. */
		setBoard: method(obj({ crew: CrewId, cap: int() })),
		/**
		 * Stores a post of a crew session, once per call, with its claim, and what it wakes the captain with. `crew`'s
		 * sessions are `members`: a claim of any other ended. Refused past a limit, by which one; then a claim, or its end,
		 * still counts. `full` is what the captain reads once the last one is made.
		 */
		post: method(
			obj({
				crew: CrewId,
				members: arr(SessionId),
				post: obj({
					session: SessionId,
					name: str(),
					kind: PostKind,
					text: str(),
					files: arr(ClaimedFile),
					to: arr(SessionId),
					at: EpochMs,
				}),
				call: str(),
				wake: Wake,
				full: Wake,
			}),
			obj({
				refused: str<"" | "off" | "crew" | "session">(),
				overlaps: arr(obj({ session: SessionId, files: arr(str()) })),
			}),
		),
		/** The newest posts of a crew before `before`, the newest first. */
		posts: method(obj({ crew: CrewId, before: opt(int()), limit: int() }), arr(Post)),
		/** How many posts count against the limit now. */
		postsUsed: method(obj({ crew: CrewId, now: EpochMs }), int()),
		/** Posts of a crew after `after`, the oldest first. */
		postsSince: method(obj({ crew: CrewId, after: int() }), arr(Post)),
		claims: method(obj({ crew: CrewId, members: arr(SessionId) }), arr(ClaimRow)),
		boardReads: method(obj({ crew: CrewId }), arr(BoardReadRow)),
		gotBoard: method(obj({ crew: CrewId, session: SessionId, got: Got, apart: opt(bool()) })),
		/** Gives the captain questions to `session` that didn't reach it, once each. */
		handOver: method(obj({ crew: CrewId, posts: arr(obj({ seq: int(), wake: Wake })), at: EpochMs })),
		/** The questions only to others that no captain was woken with. */
		askedOnly: method(obj({ crew: CrewId, session: SessionId, now: EpochMs }), arr(Post)),
	},
});

export const CaptainsV1 = captainsPlugin.table("captains", {
	version: 1,
	columns: {
		captain: WorkspaceId,
		crew: str<CrewId>(),
		name: str(),
		purpose: str(),
		session: str<SessionId | "">(),
		files: json(union([Files, nul()]), { version: 1 }),
		greeted: bool(),
		about: str(),
	},
	key: ["captain"],
	indexes: { by_crew: ["crew"] },
});

/** Version 2: the face. */
export const CaptainsV2 = evolveTable(CaptainsV1, (t) => t.add("face", str({ default: "" })));

/** Version 3: the crew limit. */
export const CaptainsV3 = evolveTable(CaptainsV2, (t) => t.add("crewLimit", int({ default: DEFAULT_LIMIT })));

/** Version 4: what the crew spent. */
const CaptainsV4 = evolveTable(CaptainsV3, (t) =>
	t.add("spent", int({ default: 0 })).add("unpriced", bool({ default: false })),
);

/** Version 5: its Decisions. */
const CaptainsV5 = evolveTable(CaptainsV4, (t) => t.add("decisions", str<DocumentId | "">({ default: "" })));

/** Version 6: its fresh start once it is quiet, which those made before don't have. */
const CaptainsV6 = evolveTable(CaptainsV5, (t) =>
	t.add("restAfter", int({ default: 0 })).add("resting", bool({ default: false })),
);

/** Version 7: its crew's board, which those made before don't have. */
const Captains = evolveTable(CaptainsV6, (t) =>
	t
		.add("boardCap", int({ default: 0 }))
		.add("boardSeq", int({ default: 0 }))
		.add("boardTick", int({ default: 0 }))
		.add("boardSince", int({ default: 0 })),
);

export const Started = captainsPlugin.table("started", {
	version: 1,
	columns: { session: SessionId, crew: str<CrewId>(), role: str<Role | "">(), startedAt: int<EpochMs>() },
	key: ["session"],
});

/** The sessions captains follow in people's projects. */
const Followed = captainsPlugin.table("followed", {
	version: 1,
	columns: {
		session: SessionId,
		crew: str<CrewId>(),
		captain: WorkspaceId,
		person: str<PersonId | "">(),
		at: int<EpochMs>(),
		answeredAt: int<EpochMs>(),
		endedAt: int<EpochMs>(),
	},
	key: ["session"],
});

/** What people allowed captains outside their places. */
const Access = captainsPlugin.table("access", {
	version: 1,
	columns: {
		captain: WorkspaceId,
		place: WorkspaceId,
		crew: str<CrewId>(),
		session: SessionId,
		person: str<PersonId>(),
		role: str<AccessRole>(),
		had: json(arr(GivenRole), { version: 1 }),
		at: int<EpochMs>(),
		ended: str(),
		cleared: bool(),
	},
	key: ["captain", "place"],
});

/** What a person chose as they made a captain, until their browser gives it. */
const Wishes = captainsPlugin.table("wishes", {
	version: 1,
	columns: {
		crew: str<CrewId>(),
		person: str<PersonId>(),
		access: json(AccessWish, { version: 1 }),
		at: int<EpochMs>(),
	},
	key: ["crew"],
});

/** Where captains were tagged. */
const Tagged = captainsPlugin.table("tagged", {
	version: 1,
	columns: {
		chat: SessionId,
		tag: int(),
		captain: WorkspaceId,
		person: str<PersonId>(),
		at: int<EpochMs>(),
		posts: int(),
		state: str<TagRow["state"]>(),
	},
	key: ["chat", "tag", "captain"],
	indexes: { by_captain: ["captain"] },
});

export const HeldV1 = captainsPlugin.table("held", {
	version: 1,
	columns: {
		captain: WorkspaceId,
		seq: int(),
		session: SessionId,
		run: str(),
		name: str(),
		text: str(),
		heldAt: int<EpochMs>(),
		before: int(),
	},
	key: ["captain", "seq"],
});

/** Version 2: every report goes through here, not only those that came while the chat was away, as these all did. */
const Held = evolveTable(HeldV1, (t) =>
	t
		.add("away", bool({ default: true }))
		.add("urgent", bool({ default: false }))
		.add("sending", bool({ default: false }))
		.add("from", str<HeldRow["from"]>({ default: "crew" })),
);

const AmountOrNull = union([num(), nul()]);

/** The runs already reported, by session, in the order of `seq`. */
const Reported = captainsPlugin.table("reported", {
	version: 1,
	columns: { session: SessionId, run: str(), seq: int() },
	key: ["session", "run"],
});

const Goals = captainsPlugin.table("goals", {
	version: 1,
	columns: {
		crew: str<CrewId>(),
		goal: int(),
		/** The tool call that proposed it. */
		call: str(),
		revision: int(),
		status: str<GoalStatus>(),
		terms: json(GoalTerms, { version: 1 }),
		value: json(AmountOrNull, { version: 1 }),
		done: int(),
		met: bool(),
		spent: int(),
		unpriced: bool(),
		proposedAt: int<EpochMs>(),
		/** When it was approved; 0: not yet. */
		startedAt: int(),
	},
	key: ["crew", "goal"],
});

const Steps = captainsPlugin.table("steps", {
	version: 1,
	columns: {
		crew: str<CrewId>(),
		seq: int(),
		goal: int(),
		/** The tool call that recorded it; `""` for a person's act. */
		call: str(),
		at: int<EpochMs>(),
		kind: str<StepKind>(),
		value: json(AmountOrNull, { version: 1 }),
		done: json(union([int(), nul()]), { version: 1 }),
		note: str(),
		evidence: str(),
		met: bool(),
	},
	key: ["crew", "seq"],
});

/** All a crew session was last known to have spent, in millionths of a dollar, and the crew that was counted for. */
const Spendings = captainsPlugin.table("spendings", {
	version: 1,
	columns: { session: SessionId, crew: str<CrewId>(), spent: int() },
	key: ["session"],
});

/** How the checks of a crew's sessions ended, up to an entry of each; no command and no output. */
const Proofs = captainsPlugin.table("proofs", {
	version: 1,
	columns: {
		session: SessionId,
		crew: str<CrewId>(),
		entry: int(),
		at: int<EpochMs>(),
		passed: int(),
		failed: int(),
		unknown: int(),
		stale: int(),
		claimed: int(),
		changed: str<Changed>(),
	},
	key: ["session"],
	indexes: { by_crew: ["crew", "at"] },
});

/** What crews said on their boards. */
const Posts = captainsPlugin.table("posts", {
	version: 1,
	columns: {
		crew: str<CrewId>(),
		seq: int(),
		/** `""`: the board's own line. */
		session: str<SessionId | "">(),
		name: str(),
		kind: str<PostKind>(),
		text: str(),
		files: json(arr(str()), { version: 1 }),
		to: json(arr(SessionId), { version: 1 }),
		at: int<EpochMs>(),
		/** The tool call it came from. */
		call: str(),
		/** A warning past a limit. */
		extra: bool(),
		/** Whether the captain was woken with it. */
		woke: bool(),
	},
	key: ["crew", "seq"],
});

const Claims = captainsPlugin.table("claims", {
	version: 1,
	columns: {
		crew: str<CrewId>(),
		session: SessionId,
		seq: int(),
		files: json(arr(ClaimedFile), { version: 1 }),
		at: int<EpochMs>(),
	},
	key: ["crew", "session"],
});

const BoardReads = captainsPlugin.table("board-reads", {
	version: 1,
	columns: {
		crew: str<CrewId>(),
		session: SessionId,
		read: json(union([ReadTo, nul()]), { version: 1 }),
		posts: int(),
		characters: int(),
		apart: bool(),
	},
	key: ["crew", "session"],
});

const postsOf = (crew: CrewId) =>
	query(Posts)
		.where((row) => eq(row.crew, crew))
		.orderBy((row) => row.seq, "desc");

const goalsOf = (crew: CrewId) =>
	query(Goals)
		.where((row) => eq(row.crew, crew))
		.orderBy((row) => row.goal, "desc");
const stepsOf = (crew: CrewId) =>
	query(Steps)
		.where((row) => eq(row.crew, crew))
		.orderBy((row) => row.seq, "desc");

const followedOf = (crew: CrewId) =>
	query(Followed)
		.where((row) => eq(row.crew, crew))
		.orderBy((row) => row.at, "desc");

const tagsOf = (captain: WorkspaceId) => query(Tagged).where((row) => eq(row.captain, captain));

/** What is kept for captain `captain`, the oldest first. */
const heldOf = (captain: WorkspaceId) =>
	query(Held)
		.where((row) => eq(row.captain, captain))
		.orderBy((row) => row.seq, "asc");

/** Serves `CaptainStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(CaptainStore, (_params, self) => {
		const captains = self.table(Captains);
		const started = self.table(Started);
		const held = self.table(Held);
		const reported = self.table(Reported);
		const goals = self.table(Goals);
		const steps = self.table(Steps);
		const spendings = self.table(Spendings);
		const followed = self.table(Followed);
		const access = self.table(Access);
		const wishes = self.table(Wishes);
		const tagged = self.table(Tagged);
		const proofs = self.table(Proofs);
		const posts = self.table(Posts);
		const claims = self.table(Claims);
		const boardReads = self.table(BoardReads);
		type Tx = Parameters<Parameters<typeof self.tx>[0]>[0];
		const all = async <T>(rows: AsyncIterable<T>): Promise<T[]> => {
			const found: T[] = [];
			for await (const row of rows) found.push(row);
			return found;
		};
		/** Remembers run `run` of `session`; `false` when it was already. */
		const remember = async (tx: Tx, session: SessionId, run: string): Promise<boolean> => {
			const runs = await all(
				tx.rows(
					reported,
					query(Reported)
						.where((row) => eq(row.session, session))
						.orderBy((row) => row.seq, "asc"),
				),
			);
			if (runs.some((row) => row.run === run)) return false;
			for (const old of runs.slice(0, Math.max(0, runs.length + 1 - REPORTED_MAX)))
				tx.delete(reported, { session, run: old.run });
			tx.put(reported, { session, run, seq: (runs.at(-1)?.seq ?? 0) + 1 });
			return true;
		};
		const ledBy = async (tx: Tx, crew: CrewId): Promise<CaptainRow | undefined> =>
			(
				await all(
					tx.rows(
						captains,
						query(Captains).where((each) => eq(each.crew, crew)),
					),
				)
			)[0];
		/** Puts `added` behind `rows`, all that is kept for their captain; while its chat is away, the oldest go past `HELD_MAX`. */
		const keep = (
			tx: Tx,
			rows: readonly HeldRow[],
			added: readonly Omit<HeldRow, "seq" | "before" | "sending">[],
		) => {
			let seq = rows.at(-1)?.seq ?? 0;
			const newest = added.map((row): HeldRow => ({ ...row, seq: ++seq, before: 0, sending: false }));
			for (const row of newest) tx.put(held, row);
			// Only while its chat is away do reports pile up; those on their way may have arrived already.
			if (newest.at(-1)?.away !== true) return;
			const waiting = [...rows.filter(({ sending }) => !sending), ...newest];
			let characters = waiting.reduce((sum, { text }) => sum + text.length, 0);
			let first = 0;
			let before = waiting[0]!.before;
			while (
				first < waiting.length - 1 &&
				(waiting.length - first > HELD_MAX.reports || characters > HELD_MAX.characters)
			) {
				const { captain, seq, text } = waiting[first++]!;
				tx.delete(held, { captain, seq });
				characters -= text.length;
				before += 1 + waiting[first]!.before;
			}
			// The oldest left says how many are gone.
			if (first > 0) tx.put(held, { ...waiting[first]!, before });
		};
		type StoredPost = RowOf<ColumnsOf<typeof Posts>>;
		/** Posts of `crew` after `after`, the newest first, as far back as `BOARD.kept` goes. */
		const postsAfter = async (tx: Tx, crew: CrewId, isAfter: (row: StoredPost) => boolean) => {
			const found: StoredPost[] = [];
			for await (const row of tx.rows(posts, postsOf(crew))) {
				if (!isAfter(row)) break;
				found.push(row);
			}
			return found;
		};
		type StoredGoal = RowOf<ColumnsOf<typeof Goals>>;
		/** The goals of `crew`, the newest first. */
		const goalsIn = (tx: Tx, crew: CrewId) => all(tx.rows(goals, goalsOf(crew)));
		/** Writes `row` with `patch` as its next revision, and `news` of it for the captain of `crew`. */
		const move = async (tx: Tx, row: StoredGoal, patch: Partial<StoredGoal>, news: GoalNews | null, at: EpochMs) => {
			const next = { ...row, ...patch, revision: row.revision + 1 };
			tx.put(goals, next);
			if (news === null) return;
			const [led] = await all(
				tx.rows(
					captains,
					query(Captains).where((each) => eq(each.crew, row.crew)),
				),
			);
			if (led === undefined || led.session === "") return;
			const { captain, session } = led;
			const seq = ((await all(tx.rows(held, heldOf(captain)))).at(-1)?.seq ?? 0) + 1;
			const run = `goal:${row.crew}:${row.goal}:${next.revision}`;
			const kept = { captain, seq, session, run, name: "Goal", heldAt: at, before: 0, away: false, sending: false };
			tx.put(held, { ...kept, text: goalNews(next, news), urgent: true, from: "goal" });
		};
		/** Adds `added` to the history of the goals of `crew`: once per transaction, whose reads don't see its writes. */
		const note = async (
			tx: Tx,
			crew: CrewId,
			added: readonly Omit<RowOf<ColumnsOf<typeof Steps>>, "crew" | "seq">[],
		) => {
			let seq = (await tx.page(steps, stepsOf(crew), 1)).items[0]?.seq ?? 0;
			for (const step of added) {
				tx.put(steps, { ...step, crew, seq: ++seq });
				if (seq > STEPS_MAX) tx.delete(steps, { crew, seq: seq - STEPS_MAX });
			}
		};
		/** A person's act as a step. */
		const act = (row: StoredGoal, kind: StepKind, words: string, at: EpochMs) => ({
			...{ goal: row.goal, call: "", at, kind, value: null, done: null },
			...{ note: words, evidence: "", met: false },
		});
		/** Goal `goal` of `crew` as a person saw it at `revision`; refused when it changed since. */
		const seen = async (tx: Tx, crew: CrewId, goal: number, revision: number): Promise<StoredGoal> => {
			const row = await tx.get(goals, { crew, goal });
			if (row === undefined || row.revision !== revision)
				throw forbidden("captains: this goal changed meanwhile", { message: messages.message("goalChanged") });
			return row;
		};
		return {
			captains: self.queries(
				captains,
				{ map: (row) => row },
				{ ofCrew: ({ crew }: { crew: CrewId }) => query(Captains).where((row) => eq(row.crew, crew)) },
			),
			started: self.queries(
				started,
				{ map: (row) => row },
				{
					ofSession: ({ session }: { session: SessionId }) =>
						query(Started).where((row) => eq(row.session, session)),
				},
			),
			of: ({ captain }, ctx) => self.tx(async (tx) => (await tx.get(captains, { captain })) ?? null, ctx),
			add: ({ captain, crew, name, purpose, face }, ctx) =>
				self.tx(async (tx) => {
					tx.put(captains, {
						captain,
						crew,
						name,
						purpose,
						session: "",
						files: null,
						greeted: false,
						about: "",
						face,
						crewLimit: DEFAULT_LIMIT,
						spent: 0,
						unpriced: false,
						decisions: "",
						restAfter: REST_AFTER,
						resting: false,
						boardCap: BOARD.cap,
						boardSeq: 0,
						boardTick: 0,
						boardSince: 0,
					});
					return null;
				}, ctx),
			setMade: ({ captain, session, files }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(captains, { captain });
					// Chosen for the chat before this one: another gets access by a new word alone.
					if (row !== undefined && row.session !== "") tx.delete(wishes, { crew: row.crew });
					tx.update(captains, { captain }, { session, files, resting: false });
					return null;
				}, ctx),
			setDecisions: ({ captain, decisions }, ctx) =>
				self.tx(async (tx) => {
					tx.update(captains, { captain }, { decisions });
					return null;
				}, ctx),
			withoutDecisions: (_args, ctx) =>
				self.tx(async (tx) => {
					const rows = await all(tx.rows(captains, query(Captains)));
					return rows.filter((row) => row.files !== null && row.decisions === "").map(({ captain }) => captain);
				}, ctx),
			setGreeted: ({ captain }, ctx) =>
				self.tx(async (tx) => {
					tx.update(captains, { captain }, { greeted: true });
					return null;
				}, ctx),
			setFace: ({ crew, face }, ctx) =>
				self.tx(async (tx) => {
					tx.updateWhere(captains, (row) => eq(row.crew, crew), { face });
					return null;
				}, ctx),
			setRest: ({ crew, after }, ctx) =>
				self.tx(async (tx) => {
					tx.updateWhere(captains, (row) => eq(row.crew, crew), { restAfter: after });
					return null;
				}, ctx),
			setResting: ({ crew, on }, ctx) =>
				self.tx(async (tx) => {
					tx.updateWhere(captains, (row) => eq(row.crew, crew), { resting: on });
					return null;
				}, ctx),
			setLimit: ({ crew, limit }, ctx) =>
				self.tx(async (tx) => {
					tx.updateWhere(captains, (row) => eq(row.crew, crew), { crewLimit: limit });
					return null;
				}, ctx),
			setAbout: ({ captain, about }, ctx) =>
				self.tx(async (tx) => {
					tx.update(captains, { captain }, { about });
					return null;
				}, ctx),
			remove: ({ crew }, ctx) =>
				self.tx(async (tx) => {
					for await (const { captain } of tx.rows(
						captains,
						query(Captains).where((row) => eq(row.crew, crew)),
					)) {
						tx.deleteWhere(held, (row) => eq(row.captain, captain));
						tx.deleteWhere(tagged, (row) => eq(row.captain, captain));
					}
					tx.deleteWhere(followed, (row) => eq(row.crew, crew));
					tx.deleteWhere(proofs, (row) => eq(row.crew, crew));
					tx.deleteWhere(posts, (row) => eq(row.crew, crew));
					tx.deleteWhere(claims, (row) => eq(row.crew, crew));
					tx.deleteWhere(boardReads, (row) => eq(row.crew, crew));
					// One whose place is archived is still to be taken back once that is restored.
					for (const { captain, place, cleared } of await all(
						tx.rows(
							access,
							query(Access).where((row) => eq(row.crew, crew)),
						),
					))
						if (cleared) tx.delete(access, { captain, place });
						else tx.update(access, { captain, place }, { ended: "chat" });
					tx.delete(wishes, { crew });
					tx.deleteWhere(goals, (row) => eq(row.crew, crew));
					tx.deleteWhere(steps, (row) => eq(row.crew, crew));
					tx.deleteWhere(captains, (row) => eq(row.crew, crew));
					return null;
				}, ctx),
			addStarted: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(started, row);
					return null;
				}, ctx),
			startedOf: ({ sessions }, ctx) =>
				self.tx(async (tx) => {
					const rows = await Promise.all(sessions.map((session) => tx.get(started, { session })));
					return rows.filter((row) => row !== undefined);
				}, ctx),
			dropStarted: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(started, { session });
					tx.delete(followed, { session });
					tx.deleteWhere(tagged, (row) => eq(row.chat, session));
					tx.deleteWhere(reported, (row) => eq(row.session, session));
					tx.delete(spendings, { session });
					tx.delete(proofs, { session });
					tx.deleteWhere(claims, (row) => eq(row.session, session));
					tx.deleteWhere(boardReads, (row) => eq(row.session, session));
					return null;
				}, ctx),
			followedOf: ({ crew }, ctx) => self.tx((tx) => all(tx.rows(followed, followedOf(crew))), ctx),
			allFollowed: (_args, ctx) => self.tx((tx) => all(tx.rows(followed, query(Followed))), ctx),
			followedRow: ({ session }, ctx) => self.tx(async (tx) => (await tx.get(followed, { session })) ?? null, ctx),
			follow: (row, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(followed, { session: row.session }))?.crew === row.crew) {
						tx.update(followed, { session: row.session }, { person: row.person });
						return null;
					}
					const rows = await all(tx.rows(followed, followedOf(row.crew)));
					for (const { session } of rows.slice(FOLLOWED_MAX - 1)) tx.delete(followed, { session });
					tx.put(followed, row);
					return null;
				}, ctx),
			unfollow: ({ session, crew, told, person }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(followed, { session });
					if (row?.crew !== crew || (person !== undefined && row.person !== person)) return null;
					if (!told)
						for (const each of await all(tx.rows(held, heldOf(row.captain))))
							if (each.session === session && each.from === "project" && !each.sending)
								tx.delete(held, { captain: row.captain, seq: each.seq });
					tx.delete(followed, { session });
					return null;
				}, ctx),
			access: self.queries(
				access,
				{ map: (row) => row },
				{
					standing: ({ crew }: { crew: CrewId }) =>
						query(Access).where((row) => and(eq(row.crew, crew), eq(row.cleared, false))),
				},
			),
			accessOf: ({ captain }, ctx) =>
				self.tx(
					(tx) =>
						all(
							tx.rows(
								access,
								query(Access).where((row) => eq(row.captain, captain)),
							),
						),
					ctx,
				),
			withAccess: (_args, ctx) =>
				self.tx(async (tx) => {
					const rows = await all(tx.rows(access, query(Access)));
					return [...new Set(rows.filter(({ cleared }) => !cleared).map((row) => row.captain))];
				}, ctx),
			allowAccess: ({ places, ...given }, ctx) =>
				self.tx(async (tx) => {
					const { captain } = given;
					const before = await Promise.all(places.map((place) => tx.get(access, { captain, place })));
					// What ended before and is gone says nothing any more.
					tx.deleteWhere(access, (row) => and(eq(row.captain, captain), eq(row.cleared, true)));
					for (const [index, place] of places.entries()) {
						const row = before[index];
						const had =
							row === undefined || row.cleared ? [] : [...row.had, { role: row.role, person: row.person }];
						tx.put(access, { ...given, place, had, ended: "", cleared: false });
					}
					return null;
				}, ctx),
			knowAccess: ({ captain, place, stands }, ctx) =>
				self.tx(async (tx) => {
					tx.update(access, { captain, place }, { ...stands, had: [] });
					return null;
				}, ctx),
			endAccess: ({ captain, place, why, at }, ctx) =>
				self.tx(async (tx) => {
					tx.update(access, { captain, place }, { ended: why, at });
					return null;
				}, ctx),
			clearAccess: ({ captain, place }, ctx) =>
				self.tx(async (tx) => {
					// A captain that is no more has nobody to tell why.
					if ((await tx.get(captains, { captain })) === undefined) tx.delete(access, { captain, place });
					else tx.update(access, { captain, place }, { cleared: true });
					return null;
				}, ctx),
			dropAccess: ({ captain, place }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(access, { captain, place });
					return null;
				}, ctx),
			wish: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(wishes, row);
					return null;
				}, ctx),
			wishOf: ({ crew }, ctx) => self.tx(async (tx) => (await tx.get(wishes, { crew })) ?? null, ctx),
			dropWish: ({ crew }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(wishes, { crew });
					return null;
				}, ctx),
			tag: (key, ctx) => self.tx(async (tx) => (await tx.get(tagged, key)) ?? null, ctx),
			tagsOf: ({ captain }, ctx) =>
				self.tx(
					async (tx) => (await all(tx.rows(tagged, tagsOf(captain)))).filter(({ state }) => state !== "closed"),
					ctx,
				),
			tagsSending: (_args, ctx) =>
				self.tx(
					(tx) =>
						all(
							tx.rows(
								tagged,
								query(Tagged).where((row) => eq(row.state, "sending")),
							),
						),
					ctx,
				),
			putTag: (row, ctx) =>
				self.tx(async (tx) => {
					for (const { chat, tag, captain, at } of await all(tx.rows(tagged, tagsOf(row.captain))))
						if (at < row.at - TAGS_KEPT) tx.delete(tagged, { chat, tag, captain });
					tx.put(tagged, row);
					return null;
				}, ctx),
			tagSent: (key, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(tagged, key))?.state === "sending") tx.update(tagged, key, { state: "sent" });
					return null;
				}, ctx),
			tagTold: (key, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(tagged, key))?.state === "sent") tx.update(tagged, key, { state: "told" });
					return null;
				}, ctx),
			tagPosted: ({ over, ...key }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(tagged, key);
					if (row !== undefined)
						tx.update(tagged, key, { posts: row.posts + 1, ...(over ? { state: "closed" as const } : {}) });
					return null;
				}, ctx),
			seen: ({ session, answeredAt, endedAt }, ctx) =>
				self.tx(async (tx) => {
					tx.update(followed, { session }, { answeredAt, endedAt });
					return null;
				}, ctx),
			hold: (report, ctx) =>
				self.tx(async (tx) => {
					const rows = await all(tx.rows(held, heldOf(report.captain)));
					// Those the version before kept are not among the remembered runs.
					if (rows.some(({ session, run }) => session === report.session && run === report.run)) return null;
					if (!(await remember(tx, report.session, report.run))) return null;
					keep(tx, rows, [{ ...report, from: report.from ?? "crew" }]);
					return null;
				}, ctx),
			skip: ({ session, run }, ctx) =>
				self.tx(async (tx) => {
					await remember(tx, session, run);
					return null;
				}, ctx),
			firstHeld: ({ captain }, ctx) =>
				self.tx(async (tx) => (await tx.page(held, heldOf(captain), 1)).items[0] ?? null, ctx),
			dueIn: ({ captain, now }, ctx) =>
				self.tx(async (tx) => {
					const rows = await all(tx.rows(held, heldOf(captain)));
					const [first] = rows;
					if (first === undefined) return null;
					if (rows.some(({ sending, urgent }) => sending || urgent)) return 0;
					/** Until those of one kind are to go: never longer than `quiet`, also when the clock was set back. */
					const until = (own: readonly HeldRow[], { quiet, most }: { quiet: number; most: number }) =>
						own.length === 0
							? Number.POSITIVE_INFINITY
							: Math.max(0, Math.min(Math.min(own[0]!.heldAt + most, own.at(-1)!.heldAt + quiet) - now, quiet));
					const isPost = ({ from }: HeldRow) => from === "board";
					// What goes first takes the others along.
					return Math.min(
						until(
							rows.filter((row) => !isPost(row)),
							TOGETHER,
						),
						until(rows.filter(isPost), BOARD.wake),
					);
				}, ctx),
			take: ({ captain }, ctx) =>
				self.tx(async (tx) => {
					const rows = await all(tx.rows(held, heldOf(captain)));
					const already = rows.filter(({ sending }) => sending);
					if (already.length > 0) return already;
					let characters = 0;
					const taken: HeldRow[] = [];
					for (const row of rows) {
						characters += row.text.length;
						if (taken.length > 0 && characters > MESSAGE_MAX) break;
						taken.push({ ...row, sending: true });
					}
					for (const row of taken) tx.put(held, row);
					return taken;
				}, ctx),
			waiting: ({ captain }, ctx) => self.tx((tx) => all(tx.rows(held, heldOf(captain))), ctx),
			drop: ({ captain, seqs }, ctx) =>
				self.tx(async (tx) => {
					for (const { seq, sending } of await all(tx.rows(held, heldOf(captain))))
						if (!sending && seqs.includes(seq)) tx.delete(held, { captain, seq });
					return null;
				}, ctx),
			sent: ({ captain }, ctx) =>
				self.tx(async (tx) => {
					for (const { seq, sending } of await all(tx.rows(held, heldOf(captain))))
						if (sending) tx.delete(held, { captain, seq });
					return null;
				}, ctx),
			heldFor: (_args, ctx) =>
				self.tx(async (tx) => {
					const found = new Set<WorkspaceId>();
					for await (const { captain } of tx.rows(held, query(Held))) found.add(captain);
					return [...found];
				}, ctx),
			goals: self.queries(goals, { map: goalOf }, { ofCrew: ({ crew }: { crew: CrewId }) => goalsOf(crew) }),
			steps: self.queries(
				steps,
				{ map: ({ crew: _crew, call: _call, ...step }) => step },
				{ ofCrew: ({ crew }: { crew: CrewId }) => stepsOf(crew) },
			),
			running: ({ crew }, ctx) =>
				self.tx(async (tx) => {
					const row = (await goalsIn(tx, crew)).find(isRunning);
					return row === undefined ? null : goalOf(row);
				}, ctx),
			propose: ({ crew, terms, call, at }, ctx) =>
				self.tx(async (tx) => {
					const rows = await goalsIn(tx, crew);
					const same = rows.find((row) => row.call === call);
					if (same !== undefined) return same.goal;
					const open = rows.find(({ status }) => status === "proposed");
					if (open !== undefined) {
						tx.put(goals, { ...open, terms, call, revision: open.revision + 1, proposedAt: at });
						return open.goal;
					}
					const goal = (rows[0]?.goal ?? 0) + 1;
					tx.put(goals, {
						...{ crew, goal, call, revision: 1, status: "proposed", terms, value: null, done: 0, met: false },
						...{ spent: 0, unpriced: false, proposedAt: at, startedAt: 0 },
					});
					return goal;
				}, ctx),
			progress: ({ crew, goal, call, at, value, done, note: words, evidence = "", met }, ctx) =>
				self.tx(async (tx) => {
					const before = await all(tx.rows(steps, stepsOf(crew)));
					if (before.some((step) => step.call === call)) return null;
					const row = await tx.get(goals, { crew, goal });
					if (row === undefined || !isRunning(row))
						throw forbidden(`captains: goal ${goal} is not at work: a person approves a goal before it starts`);
					const { metric, parts } = row.terms;
					if (value !== undefined && metric === null)
						throw forbidden(`captains: goal ${goal} has no number to move: leave out \`value\``);
					if (done !== undefined && (parts === null || done > parts))
						throw forbidden(
							parts === null
								? `captains: goal ${goal} counts no parts: leave out \`done\``
								: `captains: goal ${goal} has only ${parts} parts`,
						);
					const now = { value: value ?? row.value, done: done ?? row.done, met: met ?? row.met };
					tx.put(goals, { ...row, ...now });
					const step = {
						...{ goal, call, at, kind: "progress" as const, note: words, evidence, met: met ?? false },
						...{ value: value ?? null, done: done ?? null },
					};
					await note(tx, crew, [step]);
					return null;
				}, ctx),
			agree: ({ crew, goal, revision, terms, note: words, at }, ctx) =>
				self.tx(async (tx) => {
					const row = await seen(tx, crew, goal, revision);
					const fresh = row.status === "proposed";
					if (!fresh && !isRunning(row)) throw forbidden("captains: this goal is over");
					const [led] = await all(
						tx.rows(
							captains,
							query(Captains).where((each) => eq(each.crew, crew)),
						),
					);
					const before = fresh ? (await goalsIn(tx, crew)).find(isRunning) : undefined;
					if (before !== undefined) await move(tx, before, { status: "ended" }, null, at);
					// A limit the person lowered since is not raised by a change of something else.
					if (led !== undefined && terms.crew > led.crewLimit && (fresh || terms.crew > row.terms.crew))
						tx.update(captains, { captain: led.captain }, { crewLimit: terms.crew });
					const patch = fresh ? { terms, status: "active" as const, startedAt: at } : { terms };
					await move(tx, row, patch, { kind: fresh ? "approved" : "changed", note: words }, at);
					await note(tx, crew, [
						...(before === undefined ? [] : [act(before, "ended", "", at)]),
						act(row, fresh ? "approved" : "changed", words, at),
					]);
					return null;
				}, ctx),
			settle: ({ crew, goal, revision, to, note: words, at }, ctx) =>
				self.tx(async (tx) => {
					const row = await seen(tx, crew, goal, revision);
					const kind = SETTLED[row.status]?.[to];
					if (kind === undefined) throw forbidden(`captains: a goal ${row.status} can't become ${to}`);
					// A pause wakes nobody: the captain's prompt says it from its next step on.
					const news = kind === "paused" ? null : { kind, note: words };
					await move(tx, row, { status: to }, news, at);
					await note(tx, crew, [act(row, kind, words, at)]);
					return null;
				}, ctx),
			addSpent: ({ crew, session, dollars, unpriced }, ctx) =>
				self.tx(async (tx) => {
					const [led] = await all(
						tx.rows(
							captains,
							query(Captains).where((each) => eq(each.crew, crew)),
						),
					);
					if (led === undefined) return null;
					const known = await tx.get(spendings, { session });
					const start = await tx.get(started, { session });
					const goal = (await goalsIn(tx, crew)).find(isRunning);
					const spent = millionths(dollars);
					const own = start?.crew === crew;
					// What a session spent before it joined, or before anyone counted it, is not this crew's.
					const counted = known?.crew === crew ? known.spent : known === undefined && own ? 0 : spent;
					const more = Math.max(0, spent - counted);
					tx.put(spendings, { session, crew, spent: Math.max(spent, known?.crew === crew ? known.spent : 0) });
					if (more > 0 || (unpriced && !led.unpriced))
						tx.update(
							captains,
							{ captain: led.captain },
							{ spent: led.spent + more, unpriced: led.unpriced || unpriced },
						);
					if (goal === undefined) return null;
					// Its first count may hold what it spent before the goal.
					const forGoal = known !== undefined || (start?.startedAt ?? 0) >= goal.startedAt ? more : 0;
					if (forGoal > 0 || (unpriced && !goal.unpriced))
						tx.put(goals, { ...goal, spent: goal.spent + forGoal, unpriced: goal.unpriced || unpriced });
					return null;
				}, ctx),
			proofs: self.queries(
				proofs,
				{ map: ({ crew: _crew, ...line }) => line },
				{
					ofCrew: ({ crew }: { crew: CrewId }) =>
						query(Proofs)
							.where((row) => eq(row.crew, crew))
							.orderBy((row) => row.at, "desc"),
				},
			),
			keepProof: ({ crew, line }, ctx) =>
				self.tx(async (tx) => {
					const known = await tx.get(proofs, { session: line.session });
					if (known === undefined || known.crew !== crew || known.entry <= line.entry)
						tx.put(proofs, { ...line, crew });
					return null;
				}, ctx),
			dropProof: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(proofs, { session });
					return null;
				}, ctx),
			setBoard: ({ crew, cap }, ctx) =>
				self.tx(async (tx) => {
					const led = await ledBy(tx, crew);
					if (led === undefined) return null;
					const isBack = led.boardCap === 0 && cap > 0;
					// Old claims would warn of work long over; whoever is at work claims anew.
					if (isBack) tx.deleteWhere(claims, (row) => eq(row.crew, crew));
					const patch = {
						...{ boardCap: cap, boardTick: led.boardTick + 1 },
						...(isBack ? { boardSince: led.boardSeq } : {}),
					};
					tx.update(captains, { captain: led.captain }, patch);
					return null;
				}, ctx),
			post: ({ crew, members, post, call, wake, full }, ctx) =>
				self.tx(async (tx) => {
					const { session, kind, at } = post;
					const led = await ledBy(tx, crew);
					if (led === undefined || led.boardCap === 0) return { refused: "off" as const, overlaps: [] };
					const recent = await postsAfter(tx, crew, (row) => at - row.at < DAY);
					const holds = await all(
						tx.rows(
							claims,
							query(Claims).where((row) => eq(row.crew, crew)),
						),
					);
					const rows = await all(tx.rows(held, heldOf(led.captain)));
					const overlaps =
						kind === "claim"
							? holds
									.filter((row) => row.session !== session && members.includes(row.session))
									.map((row) => ({ session: row.session, files: overlapsOf(post.files, row.files) }))
									.filter(({ files }) => files.length > 0)
							: [];
					if (recent.some((row) => row.session === session && row.call === call))
						return { refused: "" as const, overlaps };
					const may = admits(recent, { session, kind, cap: led.boardCap, now: at });
					const refused = typeof may === "string" ? may : ("" as const);
					let seq = led.boardSeq;
					const news: Parameters<typeof keep>[2][number][] = [];
					/** Stores one, and wakes the captain with it. */
					const put = (row: Omit<StoredPost, "crew" | "seq" | "woke">, woken: Static<typeof Wake>) => {
						tx.put(posts, { ...row, crew, seq: ++seq, woke: woken !== null });
						if (seq > BOARD.kept) tx.delete(posts, { crew, seq: seq - BOARD.kept });
						const { captain, session: chat } = led;
						if (woken === null || chat === "") return;
						const isOwn = row.session === "";
						const by = row.session === "" ? chat : row.session;
						// The board's own line is the plugin's, as a goal's news is.
						const from = isOwn ? ("goal" as const) : ("board" as const);
						const kept = {
							captain,
							session: by,
							run: `post:${seq}`,
							heldAt: at,
							urgent: false,
							from,
						};
						news.push({ ...kept, ...woken });
					};
					if (typeof may !== "string") {
						const files = post.files.map(({ shown }) => shown);
						put({ ...post, files, call, extra: may.extra }, wake);
					}
					// The card must not say who holds what wrongly, also when nobody is told.
					for (const row of holds)
						if (
							!members.includes(row.session) ||
							(row.session === session && (kind === "claim" || kind === "done"))
						)
							tx.delete(claims, { crew, session: row.session });
					if (kind === "claim" && post.files.length > 0)
						tx.put(claims, { crew, session, seq: refused === "" ? seq : 0, files: post.files, at });
					if (typeof may !== "string" && may.full)
						put(
							{ session: "", name: "", kind: "full", text: "", files: [], to: [], at, call: "", extra: false },
							full,
						);
					if (news.length > 0) keep(tx, rows, news);
					tx.update(captains, { captain: led.captain }, { boardSeq: seq, boardTick: led.boardTick + 1 });
					return { refused, overlaps };
				}, ctx),
			posts: ({ crew, before, limit }, ctx) =>
				self.tx(async (tx) => {
					const found: Post[] = [];
					for await (const row of tx.rows(posts, postsOf(crew))) {
						if (before !== undefined && row.seq >= before) continue;
						if (found.length === limit) break;
						found.push(postOf(row));
					}
					return found;
				}, ctx),
			postsUsed: ({ crew, now }, ctx) =>
				self.tx(
					async (tx) =>
						(await postsAfter(tx, crew, (row) => now - row.at < DAY)).filter(
							({ kind, extra }) => kind !== "full" && !extra,
						).length,
					ctx,
				),
			postsSince: ({ crew, after }, ctx) =>
				self.tx(async (tx) => (await postsAfter(tx, crew, (row) => row.seq > after)).map(postOf).reverse(), ctx),
			claims: ({ crew, members }, ctx) =>
				self.tx(async (tx) => {
					const rows = await all(
						tx.rows(
							claims,
							query(Claims).where((row) => eq(row.crew, crew)),
						),
					);
					return rows
						.filter(({ session }) => members.includes(session))
						.map(({ crew: _crew, ...claim }) => claim)
						.sort((a, b) => a.at - b.at);
				}, ctx),
			boardReads: ({ crew }, ctx) =>
				self.tx(async (tx) => {
					const rows = await all(
						tx.rows(
							boardReads,
							query(BoardReads).where((row) => eq(row.crew, crew)),
						),
					);
					return rows.map(({ crew: _crew, ...row }) => row);
				}, ctx),
			gotBoard: ({ crew, session, got, apart }, ctx) =>
				self.tx(async (tx) => {
					const known = await tx.get(boardReads, { crew, session });
					const row = { crew, session, ...got, apart: apart ?? known?.apart ?? false };
					if (known !== undefined && JSON.stringify(known) === JSON.stringify(row)) return null;
					const led = await ledBy(tx, crew);
					tx.put(boardReads, row);
					if (led !== undefined) tx.update(captains, { captain: led.captain }, { boardTick: led.boardTick + 1 });
					return null;
				}, ctx),
			askedOnly: ({ crew, session, now }, ctx) =>
				self.tx(
					async (tx) =>
						(await postsAfter(tx, crew, (row) => now - row.at < DAY))
							.filter(({ kind, woke, to }) => kind === "question" && !woke && to.includes(session))
							.map(postOf),
					ctx,
				),
			handOver: ({ crew, posts: asked, at }, ctx) =>
				self.tx(async (tx) => {
					const led = await ledBy(tx, crew);
					if (led === undefined || led.session === "") return null;
					const rows = await all(tx.rows(held, heldOf(led.captain)));
					const news: Parameters<typeof keep>[2][number][] = [];
					for (const { seq, wake } of asked) {
						const row = await tx.get(posts, { crew, seq });
						if (row === undefined || row.woke || row.session === "" || wake === null) continue;
						tx.put(posts, { ...row, woke: true });
						const kept = { captain: led.captain, session: row.session, run: `post:${seq}`, heldAt: at };
						news.push({ ...kept, ...wake, urgent: false, from: "board" });
					}
					if (news.length > 0) keep(tx, rows, news);
					return null;
				}, ctx),
		};
	});
}

const isRunning = ({ status }: { readonly status: GoalStatus }) => status === "active" || status === "paused";

/** What a person may do to a goal in each status, by the status it gets. */
const SETTLED: {
	readonly [from in GoalStatus]?: { readonly [to in GoalStatus]?: (StepKind & GoalNews["kind"]) | "paused" };
} = {
	proposed: { declined: "declined" },
	active: { paused: "paused", ended: "ended" },
	paused: { active: "resumed", ended: "ended" },
};

/** Post `row` as the crew and the page see it; the board's own line is by nobody. */
const postOf = ({ seq, session, name, kind, text, files, to, at }: RowOf<ColumnsOf<typeof Posts>>): Post => ({
	...{ seq, name, kind, text, files, to, at },
	// Cast: `""` names no session, and equals none.
	session: session as SessionId,
});

/** Goal `row` as the captain and the page see it. */
function goalOf(row: RowOf<ColumnsOf<typeof Goals>>): Goal {
	const { crew: _crew, call: _call, startedAt: _startedAt, ...goal } = row;
	return { ...goal, spent: dollarsOf(row.spent) };
}
