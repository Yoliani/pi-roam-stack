// What a harness tells of itself while it works in a conversation: its commands, its plan, what is used of its limits, its
// mode, and whether it takes a message in the middle of a turn. Read in `reading.ts`, kept in the session's own store
// (`now-doc.ts`), shown under the message box. Also what this Pi learned of the harnesses' own models.
//
// Models come from each harness's own list (`lists.ts`), and from what it tells when it works: then that counts.

import {
	arr,
	bool,
	int,
	method,
	nul,
	num,
	obj,
	oneOf,
	Server,
	Session,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { HARNESS_ID_MAX, type HarnessId } from "../harnesses.ts";
import { harnessesPlugin } from "../plugin.ts";
import { OwnModel } from "./models.ts";

/** One of its commands, given as `/name`. */
export const Command = obj({ name: str(), about: str() });
export type Command = Static<typeof Command>;

/** A limit of the person's plan: `used` in percent; `resetsAt` as an ISO date, `""`: not told. */
export const Limit = obj({ name: str(), used: num(), resetsAt: str() });
export type Limit = Static<typeof Limit>;

export const PlanStep = obj({ text: str(), state: oneOf("todo", "doing", "done") });
export type PlanStep = Static<typeof PlanStep>;

/** A model, an effort and a speed, in the harness's words; `""`: it tells none, or its normal speed. */
export const Choice = obj({ model: str(), effort: str(), speed: str() });
export type Choice = Static<typeof Choice>;
export const NO_CHOICE: Choice = { model: "", effort: "", speed: "" };

export const Now = obj({
	/** Whose this is; `""`: no harness worked here yet. */
	harness: str<HarnessId | "">({ max: HARNESS_ID_MAX }),
	commands: arr(Command),
	limits: arr(Limit),
	plan: arr(PlanStep),
	/** The name of its mode; `""`: it has none. */
	mode: str(),
	/** Whether it takes a message in the middle of a turn. */
	steers: oneOf("yes", "no"),
	/** What it says it works with. */
	runs: Choice,
	/** What was chosen, where it works with something else; `null`: as chosen, or the harness's own default was. */
	asked: union([nul(), Choice]),
	/** What it says of its speed, where that isn't the one chosen. */
	why: str(),
});
export type Now = Static<typeof Now>;
/** Told before 0.8.0: without what it works with. */
export type OldNow = Omit<Now, "runs" | "asked" | "why">;
export const NOTHING: Now = {
	harness: "",
	commands: [],
	limits: [],
	plan: [],
	mode: "",
	steers: "yes",
	runs: NO_CHOICE,
	asked: null,
	why: "",
};

/** What the harness of a conversation told of itself, for who reads the chat. */
export const HarnessNow = harnessesPlugin.remote("now", {
	version: 3,
	params: { session: SessionId, conversation: ConversationKey },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: { now: Now },
	ticks: { read: { gives: ["now"] } },
});

/** What a machine's harness has: the ids of its models, and when its list was last read (0: only told at work). */
const OnMachine = obj({ machine: str(), at: int({ min: 0 }), models: arr(str()) });

/** What this Pi knows of a harness's own models. */
export const Known = obj({
	models: arr(OwnModel),
	/** The size of its context with the model it takes by itself; 0: not told yet. */
	window: int({ min: 0 }),
	machines: arr(OnMachine),
	/** Choices of before 0.8.0, when each effort and speed of a model was a model of its own: they go on working. */
	old: arr(obj({ id: str(), name: str() })),
});
export type Known = Static<typeof Known>;
export const UNKNOWN: Known = { models: [], window: 0, machines: [], old: [] };

/** `machine`: where it was told, `""`: not known; `isList`: by its list, not at work. */
export const Learn = method(
	obj({ harness: str<HarnessId>({ max: HARNESS_ID_MAX }), known: Known, machine: str(), isList: bool() }),
);

/** For the sessions' workers alone: what a harness told as it started. */
export const HarnessModels = harnessesPlugin.remote("models", {
	version: 3,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { learn: Learn },
});

/**
 * The most models kept of a harness: OpenCode told 516 (2.5.1). Of more, the first in the harness's own order are, and
 * whichever was at work.
 */
export const MODELS_MAX = 1_000;
/** How long a model stays listed after a harness last told of it. */
const LISTED_MS = 30 * 86_400_000;
const DAY_MS = 86_400_000;

/** How a model is told: by `list` or at work, on `machine`, at `at`. */
export type Told = { readonly machine: string; readonly isList: boolean; readonly at: number };

/**
 * `before` with what was told `since`. Machines have different models, and Pi refuses a chat's model once it isn't listed:
 * so one that wasn't told of again stays for a while. What a harness told of a model at work counts more than its list.
 */
export function learned(before: Known, since: Known, { machine, isList, at }: Told): Known {
	const seen = Math.floor(at / DAY_MS) * DAY_MS;
	const known = new Map(before.models.map((one) => [one.id, one]));
	const told = new Set(since.models.map(({ id }) => id));
	const all = [
		...since.models.map((one) => merged(known.get(one.id), { ...one, seen }, isList)),
		...before.models.filter((one) => !told.has(one.id) && seen - one.seen < LISTED_MS),
	];
	let room = MODELS_MAX - all.filter(({ isUsed }) => isUsed).length;
	const models = all.filter(({ isUsed }) => isUsed || room-- > 0);
	const there = before.machines.find((one) => one.machine === machine);
	const ids = since.models.map(({ id }) => id);
	return {
		models,
		window: since.window || before.window,
		machines:
			machine === "" || ids.length === 0
				? before.machines
				: [
						...before.machines.filter((one) => one !== there),
						{ machine, at: isList ? at : (there?.at ?? 0), models: ids },
					].sort((a, b) => a.machine.localeCompare(b.machine)),
		old: before.old,
	};
}

function merged(before: OwnModel | undefined, since: OwnModel, isList: boolean): OwnModel {
	if (before === undefined) return since;
	const [first, second] = isList && before.isUsed ? [before, since] : [since, before];
	const efforts = first.efforts ?? second.efforts;
	const speeds = (first.speeds ?? second.speeds)?.map((speed) => {
		// The list says more of a speed than the harness at work.
		const [listed, other] = [isList ? since : before, isList ? before : since].map((one) =>
			one.speeds?.find(({ id }) => id === speed.id),
		);
		return { ...speed, about: listed?.about || other?.about || "", times: listed?.times || other?.times || 0 };
	});
	const start = since.first ?? before.first;
	return {
		id: since.id,
		// Its list and its work may name it differently: one name stays, the list's where there is one.
		name: isList ? since.name : before.name,
		window: since.window || before.window,
		seen: since.seen,
		...(efforts && { efforts }),
		...(start && { first: start }),
		...(speeds && { speeds }),
		...((since.isUsed || before.isUsed) && { isUsed: true }),
	};
}
