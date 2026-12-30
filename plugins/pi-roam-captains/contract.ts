// What a captain is, for every facet. A captain is a place (`Captain`) holding its own chat, a session, and the
// sessions it directs, its crew: every other session in that place. Its fixed thing (`CrewKind`) is what the agents
// reach: the captain's own agent directs the crew through it, a crew session's agent reports through it. The server
// decides which of the two a caller is, never the caller. Data only.

import {
	arr,
	bool,
	defineSummary,
	EpochMs,
	editor,
	type IdOf,
	int,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	PersonId,
	participant,
	Session,
	SessionId,
	type Static,
	str,
	union,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { DocumentId } from "@earendil-works/pi-roam/v1/markdown-documents";
import {
	ControlAnswer,
	LocationChoiceInput,
	LocationChoiceInputOrNull,
	ModelChoiceOrNull,
} from "@earendil-works/pi-roam/v1/sessions";
import { messages } from "./messages.ts";
import { captainsPlugin } from "./plugin.ts";

/** What a captain is for, in its maker's words. */
export const Purpose = str({ max: 20_000 });

/** The most characters of a captain's line. */
export const ABOUT_MAX = 200;

/** The line under a captain's name: what it is for, in the captain's own words or a person's. */
export const About = str({ max: ABOUT_MAX });

/** A message to a session, or a report of one. */
export const Message = str({ min: 1, max: 100_000 });

/** A rule a captain learns: one short sentence, as it is read in every request. */
export const Rule = str({ min: 1, max: 240 });

/** A decision, or its reason, in a sentence or two. */
export const Decision = str({ min: 1, max: 600 });

/** What a captain says in a chat it was tagged in. */
export const Reply = str({ min: 1, max: 20_000 });

const Name = str({ min: 1, max: 200 });

/** A captain's own chat; `null` for the moment between its make and its chat's. */
const Chat = union([SessionId, nul()]);

const PICTURE = "data:image/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+";

/** A captain's face before the library's avatars. */
const FaceV1 = str({ max: 60_000, pattern: `^(|drawn:[0-9]{1,2}|${PICTURE})$` });

/**
 * A captain's face: a drawn one by its number (`drawn:3`), an avatar of the Winkfold library by its pack and name there
 * (`winkfold:doodles/side-eye`), a picture as a small `data:` image the page made of an upload, or `""` for the drawn
 * one its id picks.
 */
export const Face = str({
	max: 60_000,
	pattern: `^(|drawn:[0-9]{1,2}|winkfold:[a-z]{1,20}/[a-z0-9-]{1,40}|${PICTURE})$`,
});

/** What lists show of a captain: its own chat, which its row opens, its line, its face and the goal it proposes, or `""`. */
export const CaptainSummary = defineSummary({
	version: 3,
	schema: obj({ session: Chat, about: About, face: str(), proposal: str() }),
	fields: ["about"],
	// Version 1 had no face, version 2 no proposal.
	migrate: (old) => ({ face: "", ...(old as { session: SessionId | null; about: string }), proposal: "" }),
});

/** What a captain's row says of it (see `CaptainSummary`). */
export type CaptainSummary = Static<typeof CaptainSummary.schema>;

/** The roles a person may give a captain outside its own place. */
export const AccessRole = oneOf("editor", "admin");

/** A role a person may give a captain (see `AccessRole`). */
export type AccessRole = Static<typeof AccessRole>;

/** What a person wants a captain to be, and where: at the whole Pi, by its id, or at some of its places. */
export const AccessWish = obj({ role: AccessRole, places: arr(WorkspaceId, { min: 1, max: 50 }) });

/** What a person wants a captain to be, and where (see `AccessWish`). */
export type AccessWish = Static<typeof AccessWish>;

/** A captain's make input: a field left out follows the nearest session defaults, as a new session's would. */
export const CaptainInput = obj({
	purpose: opt(Purpose),
	location: opt(LocationChoiceInputOrNull),
	model: opt(ModelChoiceOrNull),
	private: opt(bool()),
	face: opt(Face),
	/** Only a person's make may say it; their page gives it once the captain has its chat. */
	access: opt(AccessWish),
});

/** A captain's make input (see `CaptainInput`). */
export type CaptainInput = Static<typeof CaptainInput>;

/** A captain: a place with its own chat and its crew (see the file's head). */
export const Captain = captainsPlugin.workspace("captain", {
	leaf: false,
	make: { atLeast: editor },
	input: CaptainInput,
	summary: CaptainSummary,
});

/** The captain's own view: its chat under its crew. */
export const CaptainView = captainsPlugin.view("captain");

/**
 * A captain's documents: its own rules, the rules every crew session reads, and its plan. Each may be deleted; what
 * reads one then goes without.
 */
export const Files = obj({ rules: DocumentId, crewRules: DocumentId, plan: DocumentId });

/** A captain's documents (see `Files`). */
export type Files = Static<typeof Files>;

/** What a crew session is there for, when its captain said so at its start: to do work, or to check another's. */
export const Role = oneOf("worker", "verifier");

/** What a crew session is there for (see `Role`). */
export type Role = Static<typeof Role>;

/** The highest limit a person may set. */
export const LIMIT_MAX = 20;

/** How many crew sessions a captain may have at work at once. */
export const Limit = int({ min: 1, max: LIMIT_MAX });

/** A captain's limit until a person changes it. */
export const DEFAULT_LIMIT = 4;

const Amount = num({ min: -1e15, max: 1e15 });

/** The number a goal moves, from its baseline to its target. */
export const Metric = obj({
	unit: str({ max: 40 }),
	baseline: Amount,
	target: Amount,
	direction: oneOf("up", "down"),
});

/** The most a goal's budget may be, in dollars. */
export const BUDGET_MAX = 1_000_000;

/** The most parts a goal may count. */
export const PARTS_MAX = 100_000;

/**
 * What a goal is and may use, as its captain proposes it and a person agrees to it: its words; the number it moves, or
 * `null` for an outcome; how many parts it counts, if it does; how each step is checked; the crew at work at once it
 * wants; and the dollars its crew may spend before no more sessions start, if there is such a limit.
 */
export const GoalTerms = obj({
	title: str({ min: 1, max: 500 }),
	metric: union([Metric, nul()]),
	parts: union([int({ min: 1, max: PARTS_MAX }), nul()]),
	proof: str({ min: 1, max: 4_000 }),
	crew: Limit,
	budget: union([num({ min: 0.01, max: BUDGET_MAX }), nul()]),
});

/** What a goal is and may use (see `GoalTerms`). */
export type GoalTerms = Static<typeof GoalTerms>;

/** Where a goal stands; at most one is `proposed` and one `active` or `paused`. */
export const GoalStatus = oneOf("proposed", "active", "paused", "ended", "declined");

/** Where a goal stands (see `GoalStatus`). */
export type GoalStatus = Static<typeof GoalStatus>;

/**
 * A captain's goal, by its number. `revision` grows with each change of its terms or status, so a person's act on what
 * they no longer see is refused. `value`, `done` and `met` are the captain's newest word; `spent` is what the crew spent
 * in dollars since it was approved, `unpriced` whether some of that work has no price and so isn't in it.
 */
export const Goal = obj({
	goal: int(),
	revision: int(),
	status: GoalStatus,
	terms: GoalTerms,
	value: union([Amount, nul()]),
	done: int(),
	met: bool(),
	spent: num(),
	unpriced: bool(),
	proposedAt: EpochMs,
});

/** A captain's goal (see `Goal`). */
export type Goal = Static<typeof Goal>;

/** What happened to a goal. */
export const StepKind = oneOf("progress", "approved", "changed", "paused", "resumed", "ended", "declined");

/** What happened to a goal (see `StepKind`). */
export type StepKind = Static<typeof StepKind>;

const Note = str({ max: 1_000 });

/** One line of a goal's history: `value` and `done` as they were then, for `progress`, with how the captain knows. */
export const GoalStep = obj({
	goal: int(),
	seq: int(),
	at: EpochMs,
	kind: StepKind,
	value: union([Amount, nul()]),
	done: union([int(), nul()]),
	note: str(),
	evidence: str(),
	met: bool(),
});

/** One line of a goal's history (see `GoalStep`). */
export type GoalStep = Static<typeof GoalStep>;

/** What the crew spent, in dollars at the models' list prices; `unpriced`: some used a model without a price. */
export const Spent = obj({ dollars: num(), unpriced: bool() });

/** The captain's word on a goal: what is left out stays as it was. */
export const Progress = {
	goal: int(),
	value: opt(Amount),
	done: opt(int({ min: 0, max: PARTS_MAX })),
	note: str({ min: 1, max: 1_000 }),
	evidence: opt(str({ max: 2_000 })),
	met: opt(bool()),
};

const MEMBER = {
	session: SessionId,
	name: str(),
	state: oneOf("working", "idle", "failed"),
	lastActiveAt: EpochMs,
};

/** A crew session as the captain's `list` shows it. */
export const Member = obj({ ...MEMBER, role: opt(Role) });

/** A crew session (see `Member`). */
export type Member = Static<typeof Member>;

/** A session outside its crew that a captain finds by its role: `project`, the place it is in. */
export const Found = obj({
	session: SessionId,
	name: str(),
	project: str(),
	state: oneOf("working", "idle", "failed"),
	lastActiveAt: EpochMs,
});

/** A session a captain finds (see `Found`). */
export type Found = Static<typeof Found>;

/** How a crew session's run ended. */
export const Outcome = oneOf("answered", "failed", "stopped");

/** How a crew session's run ended (see `Outcome`). */
export type Outcome = Static<typeof Outcome>;

/** The most entries of a transcript in one page. */
export const TRANSCRIPT_MAX = 50;

/**
 * An entry of a transcript, quoted: who spoke (`agent`: the session's own; `session`: another session's, or a subagent),
 * by name where one is known, and the words, with the names of the tools it called. `note`: what Pi put there.
 */
export const Said = obj({
	entry: int(),
	at: union([EpochMs, nul()]),
	from: oneOf("person", "agent", "session", "plugin", "note"),
	name: opt(str()),
	text: str(),
});

/** An entry of a transcript (see `Said`). */
export type Said = Static<typeof Said>;

/** What a session does now, and how its last run ended when it does nothing. */
const SessionState = oneOf("working", "idle", "failed", "stopped");

/** A page of a transcript, the newest entry first; `next`: pass it as `before` for the page before this one. */
export const Transcript = obj({
	state: SessionState,
	entries: arr(Said),
	next: union([int(), nul()]),
});

/** A page of a transcript (see `Transcript`). */
export type Transcript = Static<typeof Transcript>;

/** What a check checks; `pages`: end-to-end and page tests; `project`: a script the project calls a check. */
export const CheckKind = oneOf("tests", "types", "lint", "pages", "project");
export type CheckKind = Static<typeof CheckKind>;

/**
 * Why nobody can say how a check ended. By its line: a `pipe`, a command after it (`next`), an `or`, a `shape` such as a
 * loop, `several` that could have failed. By how it went: in the `background`, with no end of its own (`noEnd`: stopped,
 * out of time), never `notStarted`. By what 0 means: an `option` that may change it, or it may have found nothing (`empty`).
 * By what is kept of it: `cut` short, a `harness`'s step, or its exit code `unseen`.
 */
export const Unknown = oneOf(
	"pipe",
	"next",
	"or",
	"shape",
	"several",
	"background",
	"noEnd",
	"notStarted",
	"option",
	"empty",
	"cut",
	"harness",
	"unseen",
);
export type Unknown = Static<typeof Unknown>;

/** `maybe`: something ran that could have. */
const Changed = oneOf("no", "yes", "maybe");
export type Changed = Static<typeof Changed>;

/** A check a session ran, as it last ended; `command` is that session's words, cut and without what looks like a key. */
export const ProofCheck = obj({
	kind: CheckKind,
	command: str(),
	result: oneOf("passed", "failed", "unknown"),
	why: opt(Unknown),
	/** Whether files changed after it began. */
	changed: Changed,
	at: union([EpochMs, nul()]),
	/** The subagent that ran it. */
	by: opt(str()),
});
export type ProofCheck = Static<typeof ProofCheck>;

/** What a session's transcript shows of its checks, up to entry `upTo`: read by rule, never from what its agent says. */
export const Proof = obj({
	/** The newest first; `more` older ones are left out. */
	checks: arr(ProofCheck),
	more: int(),
	/** Whether it changed files at all. */
	changed: Changed,
	/** Commands its last answer says passed, of which none stands in its transcript. */
	claimed: arr(str()),
	/** Whether all of it was read: from its start, every command in full, nothing done by others for it. */
	whole: bool(),
	upTo: int(),
	at: union([EpochMs, nul()]),
});
export type Proof = Static<typeof Proof>;

/** What a session does now, with its proof; `null`: that can't be known. */
export const ProofAnswer = obj({ state: SessionState, proof: union([Proof, nul()]) });
export type ProofAnswer = Static<typeof ProofAnswer>;

/** How many of a session's checks ended how, as its captain's page keeps them; `entry` and `at` say up to where. */
export const ProofLine = obj({
	session: SessionId,
	entry: int(),
	at: EpochMs,
	passed: int(),
	failed: int(),
	unknown: int(),
	/** Those that passed, and files changed or may have after. */
	stale: int(),
	claimed: int(),
	changed: Changed,
});
export type ProofLine = Static<typeof ProofLine>;

/** A session's proof, on its worker: for whoever may read its transcript. Asking starts no run and writes nothing. */
export const SessionProof = captainsPlugin.remote("proof", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: {
		/** `upTo`: as it stood at that entry. */
		look: method(obj({ upTo: opt(int({ min: 1 })) }), Proof),
	},
	// Named like the agent thing's Read, which it is decided by.
	ticks: { read: { gives: ["look"] } },
});

/** The tool call a request comes from: the same call seen again places nothing twice. */
const Call = str({ min: 1, max: 100 });

/**
 * What a post is: a claim of files, something found, a warning, work others can take, a question, or that a part is done.
 * `full` is the board's own line that its limit is reached.
 */
export const PostKind = oneOf("claim", "note", "warning", "patch", "question", "done", "full");
export type PostKind = Static<typeof PostKind>;

/** The most posts within 24 hours a person may let a crew make. */
export const BOARD_MAX = 500;

/** The posts a crew may make within 24 hours; 0: it has no board. */
export const BoardCap = int({ min: 0, max: BOARD_MAX });

/** The most of one post. */
export const POST_MAX = { text: 1_000, files: 20, file: 500, to: 5 } as const;

const POST = {
	seq: int(),
	session: SessionId,
	name: str(),
	kind: PostKind,
	text: str(),
	files: arr(str()),
	to: arr(SessionId),
	at: EpochMs,
};

/** A post on the crew's board; `name`: its session's then, `to`: nobody for all, `files`: as they are shown. */
export const Post = obj(POST);
export type Post = Static<typeof Post>;

/** How far a session has read: all up to `upTo`, and those `ahead` of it. */
export const ReadTo = obj({ upTo: int(), ahead: arr(int()) });
export type ReadTo = Static<typeof ReadTo>;

const GOT = { read: union([ReadTo, nul()]), posts: int({ min: 0 }), characters: int({ min: 0 }) };

/** What a session got of the board in all, as its own worker counts it. */
export const Got = obj(GOT);
export type Got = Static<typeof Got>;

/** A claimed file: as it is shown, and where it lies, by each key that tells its repository or its disk. */
export const ClaimedFile = obj({
	shown: str({ min: 1, max: 2_000 }),
	at: arr(obj({ key: str({ max: 100 }), path: str({ max: 2_000 }) }), { max: 4 }),
});
export type ClaimedFile = Static<typeof ClaimedFile>;

/** A post on its way to a session; `overlaps`: of what it claims, what meets the reader's own claim. */
export const News = obj({ ...POST, mine: bool(), overlaps: arr(str()) });
export type News = Static<typeof News>;

/** What a session gets now; `left`: how many wait for the next time, `old`: how many it isn't told any more. */
export const Delivery = obj({ news: arr(News), read: ReadTo, left: int(), old: int() });
export type Delivery = Static<typeof Delivery>;

/** The board as people and agents read it. */
export const BoardNow = obj({
	cap: BoardCap,
	/** How many of them were made within 24 hours. */
	used: int(),
	/** The newest first; `next`: pass it as `before` for those before. */
	posts: arr(Post),
	next: union([int(), nul()]),
	claims: arr(obj({ session: SessionId, name: str(), files: arr(str()), at: EpochMs, atWork: bool() })),
	overlaps: arr(obj({ sessions: arr(obj({ session: SessionId, name: str() })), files: arr(str()) })),
	/** The crew sessions it doesn't reach: a harness works there, or it is a verifier. */
	apart: arr(obj({ session: SessionId, name: str(), why: oneOf("harness", "verifier") })),
	delivered: obj({ posts: int(), characters: int() }),
});
export type BoardNow = Static<typeof BoardNow>;

const START = { name: Name, brief: Message, location: opt(LocationChoiceInput), model: opt(ModelChoice) };

/**
 * A captain's crew, its place's fixed thing. `work` is the agents' (a session's agents reach a thing from above as
 * Participants at most): the captain's own agent gets the directing methods, a crew session's only `report`; the server
 * refuses the rest at the call.
 */
export const CrewKindV1 = captainsPlugin.thing("crew", {
	version: 1,
	input: obj({ name: Name, purpose: Purpose }),
	state: { captain: Chat, about: About, files: union([Files, nul()]) },
	methods: {
		/** Starts a crew session with `brief` as its first message. */
		start: method(obj(START), obj({ session: SessionId })),
		/** Messages a crew session: at its next step with `steer`, else once its run ended. */
		send: method(obj({ session: SessionId, message: Message, steer: bool(), call: Call })),
		/** A crew session's newest final answers. */
		answers: method(obj({ session: SessionId }), ControlAnswer),
		/** Stops a crew session's run. */
		stop: method(obj({ session: SessionId }), obj({ stopped: bool() })),
		/** Archives a crew session: it leaves the lists and its work stops until a person restores it. */
		archive: method(obj({ session: SessionId })),
		/** The crew, the newest activity first. */
		list: method(obj({}), obj({ crew: arr(obj(MEMBER)) })),
		/** Sets the captain's line. */
		describe: method(obj({ about: About })),
		/** Tells the captain how a run of the calling crew session ended; `run` names it, so a retry tells it once. */
		report: method(obj({ run: Call, outcome: Outcome, text: Message })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["captain", "about", "files"], atLeast: viewer },
		work: {
			label: messages.message("tickWork"),
			for: "agents",
			gives: ["read", "start", "send", "answers", "stop", "archive", "list", "describe", "report"],
			atLeast: participant,
		},
	},
});

/** Version 2: the captain's face, which people at Editor change. */
export const CrewKindV2 = CrewKindV1.evolve(
	(e) =>
		e
			.addMethod("setFace", obj({ face: FaceV1 }), nul())
			.addTick("edit", { label: messages.message("tickEdit"), gives: ["read", "setFace"] }),
	{
		for: { edit: "people" },
		atLeast: { edit: editor },
		input: obj({ name: Name, purpose: Purpose, face: opt(FaceV1) }),
	},
);

/** Version 3: the crew limit, which people at Editor change, and the crew sessions' roles. */
export const CrewKindV3 = CrewKindV2.evolve((e) =>
	e
		.addState("limit", Limit)
		// The calling session's own; `null` for one without, and for anyone else.
		.addState("role", union([Role, nul()]))
		.args("start", obj({ ...START, role: opt(Role) }))
		.result("list", obj({ limit: Limit, crew: arr(Member) }))
		.addMethod("setLimit", obj({ limit: Limit }), nul())
		.changeTick("read", { gives: ["captain", "about", "files", "limit", "role"] })
		.changeTick("edit", { label: messages.message("tickEdit"), gives: ["read", "setFace", "setLimit"] }),
);

/** Version 4: a new chat for a captain whose own is gone, which people at Editor start. */
export const CrewKindV4 = CrewKindV3.evolve((e) =>
	e.addMethod("newChat", obj({}), nul()).changeTick("edit", {
		label: messages.message("tickEdit"),
		gives: ["read", "setFace", "setLimit", "newChat"],
	}),
);

const WORK = [
	"read",
	"start",
	"send",
	"answers",
	"stop",
	"archive",
	"list",
	"describe",
	"report",
	"propose",
	"progress",
	"tellSpent",
] as const;

/** The goal a person acts on, as they see it. */
const SEEN = { goal: int(), revision: int() };

/**
 * Version 5: goals and what the crew spent. The captain proposes a goal and records its progress; people at Editor
 * approve, change, decline, pause, resume and end it.
 */
export const CrewKindV5 = CrewKindV4.evolve((e) =>
	e
		/** The newest goals, the newest first. */
		.addState("goals", arr(Goal))
		/** The newest lines of the goals' history, the newest first. */
		.addState("steps", arr(GoalStep))
		.addState("spent", Spent)
		/** Proposes a goal, in place of one still proposed. */
		.addMethod("propose", obj({ terms: GoalTerms, call: Call }), obj({ goal: int() }))
		.addMethod("progress", obj({ ...Progress, call: Call }), nul())
		/** All the calling crew session spent so far, as its worker counts it. */
		.addMethod("tellSpent", obj({ dollars: num({ min: 0 }), unpriced: bool() }), nul())
		/** Approves a proposed goal on these terms, or puts them in place of a goal's at work. */
		.addMethod("agree", obj({ ...SEEN, terms: GoalTerms, note: Note }), nul())
		.addMethod("settle", obj({ ...SEEN, to: oneOf("active", "paused", "ended", "declined"), note: Note }), nul())
		.changeTick("read", {
			gives: ["captain", "about", "files", "limit", "role", "goals", "steps", "spent"],
		})
		.changeTick("work", {
			gives: WORK,
		})
		.changeTick("edit", {
			label: messages.message("tickEdit"),
			gives: ["read", "setFace", "setLimit", "newChat", "agree", "settle"],
		}),
);

const EDIT = [
	"read",
	"setFace",
	"setAbout",
	"setLimit",
	"newChat",
	"agree",
	"settle",
	"startCrew",
	"follow",
	"followed",
	"unfollow",
] as const;

/**
 * Version 6: faces of the Winkfold library; the captain's line, which people at Editor change too; what was said in
 * another session, for the captain's own agent; and the sessions people start for it, in its crew or in their projects,
 * those it follows there.
 */
export const CrewKindV6 = CrewKindV5.evolve(
	(e) =>
		e
			.args("setFace", obj({ face: Face }))
			.addMethod("setAbout", obj({ about: About }), nul())
			/** A page of a session's transcript: one of the crew, or one the captain's agent may read by its role there. */
			.addMethod(
				"transcript",
				obj({ session: SessionId, before: opt(int({ min: 1 })), limit: opt(int({ min: 1, max: TRANSCRIPT_MAX })) }),
				Transcript,
			)
			.changeTick("work", { gives: [...WORK, "transcript"] })
			.result("list", obj({ limit: Limit, crew: arr(Member), followed: arr(Member) }))
			/** Starts a crew session a person asked for, within the captain's limit, goal and budget. */
			.addMethod("startCrew", obj({ ...START, role: opt(Role) }), obj({ session: SessionId }))
			/**
			 * Has the captain follow a session the caller is Admin of. With `brief`, they just made it: it gets that as their
			 * first message, and is archived again if it can't. One that has begun is followed from now on.
			 */
			.addMethod("follow", obj({ session: SessionId, brief: opt(Message) }), nul())
			/** The sessions in people's projects it follows at this moment, the newest first. */
			.addMethod("followed", obj({}), obj({ sessions: arr(SessionId) }))
			.addMethod("unfollow", obj({ session: SessionId }), nul())
			.changeTick("edit", {
				label: messages.message("tickEdit"),
				gives: EDIT,
			}),
	{ input: obj({ name: Name, purpose: Purpose, face: opt(Face) }) },
);

const AT = { place: WorkspaceId, role: oneOf("viewer", "participant", "editor", "admin") };

/**
 * A captain's access outside its place, as a person sees it: what was given here, what of it is archived now
 * (`away`), and the roles someone gave it under Share; who else could steer it from within (`others`) or by what comes down
 * to it (`editors`), and the Admins above, whom nothing shuts out (`above`); why the last one ended: `""`, `chat`, `open`,
 * `taken`, or `others:` or `above:` with their names; and what the reader chose as they made it and isn't given yet.
 */
export const AccessNow = obj({
	given: arr(obj(AT)),
	away: arr(obj(AT)),
	byHand: arr(obj(AT)),
	others: arr(str()),
	editors: arr(str()),
	above: arr(str()),
	ended: str(),
	/** `isNew`: within an hour of the make. */
	wish: union([obj({ access: AccessWish, isNew: bool() }), nul()]),
});

/** A captain's access outside its place (see `AccessNow`). */
export type AccessNow = Static<typeof AccessNow>;

/**
 * Version 7: the captain's access outside its place, which only people give, change and take back; and the sessions it
 * starts there by that access.
 */
export const CrewKindV7 = CrewKindV6.evolve(
	(e) =>
		e
			/** Whether it was given some here, or some that ended may still be a role: then each tool call asks first. */
			.addState("guarded", bool())
			/** Why its access ended just now, `""` while it stands; one that may not stand is taken back first. */
			.addMethod("standing", obj({}), obj({ why: str() }))
			/** Follows a session its agent's role lets it read: from its first run with `fresh`, else from now on. */
			.addMethod("track", obj({ session: SessionId, fresh: bool() }), nul())
			.changeTick("work", { gives: [...WORK, "transcript", "standing", "track"] })
			.addMethod("access", obj({}), AccessNow)
			/** Gives these roles as the caller, in place of those given before. */
			.addMethod("giveAccess", obj({ wish: AccessWish }), nul())
			/** Takes back what was given here, and what was chosen at the make and isn't given yet. */
			.addMethod("endAccess", obj({}), nul())
			.changeTick("read", {
				gives: ["captain", "about", "files", "limit", "role", "goals", "steps", "spent", "guarded"],
			})
			.changeTick("edit", {
				label: messages.message("tickEdit"),
				gives: [...EDIT, "access", "giveAccess", "endAccess"],
			}),
	{
		input: obj({
			name: Name,
			purpose: Purpose,
			face: opt(Face),
			wish: opt(obj({ person: str<PersonId>(), access: AccessWish })),
		}),
	},
);

/** Version 8: the captain's answers in chats it was tagged in. */
export const CrewKindV8 = CrewKindV7.evolve((e) =>
	e
		/** Answers a tag in its chat, once per call; with `more`, another answer follows and the tag stays open. */
		.addMethod("reply", obj({ chat: SessionId, tag: int({ min: 1 }), text: Reply, more: bool(), call: Call }), nul())
		/** The captain's run ended: the chats that wait for its answer hear so. */
		.addMethod("tagsLeft", obj({}), nul())
		.changeTick("work", { gives: [...WORK, "transcript", "standing", "track", "reply", "tagsLeft"] }),
);

/** Version 9: the captain's Decisions. */
export const CrewKindV9 = CrewKindV8.evolve((e) =>
	e
		/** The document they are in; `null` until it is made. */
		.addState("decisions", union([DocumentId, nul()]))
		/**
		 * Adds what a person decided: in the captain's own chat, or in the one `chat` names, with `tag` for one it was
		 * tagged in.
		 */
		.addMethod(
			"decide",
			obj({ what: Decision, why: opt(Decision), chat: opt(SessionId), tag: opt(int({ min: 1 })) }),
			nul(),
		)
		/** Some of them as they stand there, by words or the newest, and how many there are. */
		.addMethod("lookUp", obj({ about: str({ max: 500 }) }), obj({ decisions: arr(str()), total: int() }))
		.changeTick("read", {
			gives: ["captain", "about", "files", "limit", "role", "goals", "steps", "spent", "guarded", "decisions"],
		})
		.changeTick("work", {
			gives: [...WORK, "transcript", "standing", "track", "reply", "tagsLeft", "decide", "lookUp"],
		}),
);

/** How long a captain is quiet before it starts fresh, in ms, unless a person chose otherwise as it is made. */
export const REST_AFTER = 2 * 3_600_000;

/** How long a captain may be quiet before it starts fresh, in ms; 0: it never does. */
export const RestAfter = int({ min: 0, max: 7 * 24 * 3_600_000 });

/** Version 10: the captain's fresh start once it is quiet, and the rules it learns from a person's corrections. */
export const CrewKindV10 = CrewKindV9.evolve((e) =>
	e
		.addState("restAfter", RestAfter)
		/** Whether it has its quiet turn: then it directs nothing. */
		.addState("resting", bool())
		/** How long it is to be quiet, and whether nothing of its is at work or waits now. */
		.addMethod("mayRest", obj({}), obj({ after: RestAfter, quiet: bool() }))
		.addMethod("rest", obj({ on: bool() }), nul())
		.addMethod("setRest", obj({ after: RestAfter }), nul())
		/** Writes a rule for the words `said` a person wrote in the captain's chat; `like`: those that come close to it. */
		.addMethod(
			"learn",
			obj({ rule: Rule, crew: bool(), said: str({ min: 1, max: 1_000 }), distinct: bool() }),
			obj({ written: bool(), like: arr(str()) }),
		)
		/** Whether the words of one of these people direct the captain. */
		.addMethod("directed", obj({ people: arr(PersonId, { max: 50 }) }), bool())
		/** Whether a rule it learned stands there as it was written. */
		.addMethod("hasRule", obj({ rule: str(), crew: bool() }), bool())
		/** Takes that one line out again; `false`: somebody changed it, and it stays. */
		.addMethod("unlearn", obj({ rule: str(), crew: bool() }), bool())
		.changeTick("read", {
			gives: [
				"captain",
				"about",
				"files",
				"limit",
				"role",
				"goals",
				"steps",
				"spent",
				"guarded",
				"decisions",
				"restAfter",
				"resting",
			],
		})
		.changeTick("work", {
			gives: [
				...WORK,
				"transcript",
				"standing",
				"track",
				"reply",
				"tagsLeft",
				"decide",
				"lookUp",
				"mayRest",
				"rest",
				"learn",
				"directed",
			],
		})
		.changeTick("edit", {
			label: messages.message("tickEdit"),
			gives: [...EDIT, "access", "giveAccess", "endAccess", "setRest", "hasRule", "unlearn"],
		}),
);

/** Version 11: what a session's transcript shows of its checks. */
export const CrewKindV11 = CrewKindV10.evolve((e) =>
	e
		/** Changes whenever what is kept of them does. */
		.addState("checked", int())
		/** Those kept of the crew's sessions the caller may read. */
		.addMethod("checks", obj({}), arr(ProofLine))
		/** Of a session the captain may read; `null`: it can't be known now. */
		.addMethod("proof", obj({ session: SessionId }), ProofAnswer)
		.changeTick("read", {
			gives: [
				"captain",
				"about",
				"files",
				"limit",
				"role",
				"goals",
				"steps",
				"spent",
				"guarded",
				"decisions",
				"restAfter",
				"resting",
				"checked",
				"checks",
			],
		})
		.changeTick("work", {
			gives: [
				...WORK,
				"transcript",
				"standing",
				"track",
				"reply",
				"tagsLeft",
				"decide",
				"lookUp",
				"mayRest",
				"rest",
				"learn",
				"directed",
				"proof",
			],
		}),
);

/** Version 12: the crew's message board, whose limit people at Editor set. */
export const CrewKind = CrewKindV11.evolve((e) =>
	e
		/**
		 * Its limit, its newest post, and what changes whenever any of it does. A verifier gets the limit alone, which says
		 * that there is a board.
		 */
		.addState("boardNow", obj({ cap: BoardCap, seq: int(), tick: int() }))
		/** For people, the captain's own agent and its crew's but verifiers. */
		.addMethod("board", obj({ before: opt(int({ min: 1 })), limit: opt(int({ min: 1, max: 50 })) }), BoardNow)
		/** Posts as the calling crew session, once per call; a verifier's warning is answered as if nobody read it. */
		.addMethod(
			"post",
			obj({
				kind: PostKind,
				text: str({ max: POST_MAX.text }),
				files: arr(ClaimedFile, { max: POST_MAX.files }),
				to: arr(SessionId, { max: POST_MAX.to }),
				call: Call,
			}),
			obj({
				overlaps: arr(obj({ session: SessionId, name: str(), files: arr(str()) })),
				resting: arr(obj({ session: SessionId, name: str() })),
			}),
		)
		/** What the calling crew session gets next, after what it got so far. */
		.addMethod("news", Got, union([Delivery, nul()]))
		/** What the calling crew session got so far, and whether a harness works in it, which the board doesn't reach. */
		.addMethod("got", obj({ ...GOT, apart: bool() }), nul())
		.addMethod("setBoard", obj({ cap: BoardCap }), nul())
		.changeTick("read", {
			gives: [
				"captain",
				"about",
				"files",
				"limit",
				"role",
				"goals",
				"steps",
				"spent",
				"guarded",
				"decisions",
				"restAfter",
				"resting",
				"checked",
				"checks",
				"boardNow",
				"board",
			],
		})
		.changeTick("work", {
			gives: [
				...WORK,
				"transcript",
				"standing",
				"track",
				"reply",
				"tagsLeft",
				"decide",
				"lookUp",
				"mayRest",
				"rest",
				"learn",
				"directed",
				"proof",
				"post",
				"news",
				"got",
			],
		})
		.changeTick("edit", {
			label: messages.message("tickEdit"),
			gives: [...EDIT, "access", "giveAccess", "endAccess", "setRest", "hasRule", "unlearn", "setBoard"],
		}),
);

/** A crew thing's id (see `CrewKind`). */
export type CrewId = IdOf<typeof CrewKind>;

/** A crew thing's id as a schema (see `CrewKind`). */
export const CrewId = str<CrewId>();
