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
	obj,
	oneOf,
	opt,
	participant,
	SessionId,
	type Static,
	str,
	union,
	viewer,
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

/** The line under a captain's name: what it does now, in its own words. */
export const About = str({ max: 200 });

/** A message to a session, or a report of one. */
export const Message = str({ min: 1, max: 100_000 });

const Name = str({ min: 1, max: 200 });

/** A captain's own chat; `null` for the moment between its make and its chat's. */
const Chat = union([SessionId, nul()]);

/**
 * A captain's face: a drawn one by its number (`drawn:3`), a picture as a small `data:` image the page made of an
 * upload, or `""` for the drawn one its id picks.
 */
export const Face = str({
	max: 60_000,
	pattern: "^(|drawn:[0-9]{1,2}|data:image/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+)$",
});

/** What lists show of a captain: its own chat, which its row opens, its line and its face. */
export const CaptainSummary = defineSummary({
	version: 2,
	schema: obj({ session: Chat, about: About, face: str() }),
	fields: ["about"],
	// Version 1 had no face.
	migrate: (old) => ({ ...(old as { session: SessionId | null; about: string }), face: "" }),
});

/** What a captain's row says of it (see `CaptainSummary`). */
export type CaptainSummary = Static<typeof CaptainSummary.schema>;

/** A captain's make input: a field left out follows the nearest session defaults, as a new session's would. */
export const CaptainInput = obj({
	purpose: opt(Purpose),
	location: opt(LocationChoiceInputOrNull),
	model: opt(ModelChoiceOrNull),
	private: opt(bool()),
	face: opt(Face),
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

/** How a crew session's run ended. */
export const Outcome = oneOf("answered", "failed", "stopped");

/** How a crew session's run ended (see `Outcome`). */
export type Outcome = Static<typeof Outcome>;

/** The tool call a request comes from: the same call seen again places nothing twice. */
const Call = str({ min: 1, max: 100 });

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
			.addMethod("setFace", obj({ face: Face }), nul())
			.addTick("edit", { label: messages.message("tickEdit"), gives: ["read", "setFace"] }),
	{
		for: { edit: "people" },
		atLeast: { edit: editor },
		input: obj({ name: Name, purpose: Purpose, face: opt(Face) }),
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
export const CrewKind = CrewKindV3.evolve((e) =>
	e.addMethod("newChat", obj({}), nul()).changeTick("edit", {
		label: messages.message("tickEdit"),
		gives: ["read", "setFace", "setLimit", "newChat"],
	}),
);

/** A crew thing's id (see `CrewKind`). */
export type CrewId = IdOf<typeof CrewKind>;

/** A crew thing's id as a schema (see `CrewKind`). */
export const CrewId = str<CrewId>();
