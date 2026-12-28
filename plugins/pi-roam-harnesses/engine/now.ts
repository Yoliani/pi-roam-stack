// What a harness tells of itself while it works in a conversation: its commands, its plan, what is used of its limits, its
// mode, and whether it takes a message in the middle of a turn. Read in `reading.ts`, kept in the session's own store
// (`now-doc.ts`), shown under the message box. Also what this Pi learned of the harnesses' own models.
//
// Models are learned when a harness starts for work: none is ever started to be asked.

import {
	arr,
	int,
	method,
	num,
	obj,
	oneOf,
	opt,
	Server,
	Session,
	SessionId,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey, ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import { HARNESS_ID_MAX, type HarnessId } from "../harnesses.ts";
import { harnessesPlugin } from "../plugin.ts";

/** One of its commands, given as `/name`. */
export const Command = obj({ name: str(), about: str() });
export type Command = Static<typeof Command>;

/** A limit of the person's plan: `used` in percent; `resetsAt` as an ISO date, `""`: not told. */
export const Limit = obj({ name: str(), used: num(), resetsAt: str() });
export type Limit = Static<typeof Limit>;

export const PlanStep = obj({ text: str(), state: oneOf("todo", "doing", "done") });
export type PlanStep = Static<typeof PlanStep>;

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
});
export type Now = Static<typeof Now>;
export const NOTHING: Now = { harness: "", commands: [], limits: [], plan: [], mode: "", steers: "yes" };

/** What the harness of a conversation told of itself, for who reads the chat. */
export const HarnessNow = harnessesPlugin.remote("now", {
	version: 2,
	params: { session: SessionId, conversation: ConversationKey },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: { now: Now },
	ticks: { read: { gives: ["now"] } },
});

/** What this Pi knows of a harness's own models. */
export const Known = obj({
	/** `efforts`, by Pi's names, only of one that was at work: a harness tells those of the model it has now alone. */
	models: arr(
		obj({ id: str(), name: str(), window: int({ min: 0 }), seen: int({ min: 0 }), efforts: opt(arr(ThinkingLevel)) }),
	),
	/** The size of its context with the model it takes by itself; 0: not told yet. */
	window: int({ min: 0 }),
});
export type Known = Static<typeof Known>;
export const UNKNOWN: Known = { models: [], window: 0 };

export const Learn = method(obj({ harness: str<HarnessId>({ max: HARNESS_ID_MAX }), known: Known }));

/** For the sessions' workers alone: what a harness told as it started. */
export const HarnessModels = harnessesPlugin.remote("models", {
	version: 2,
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

/**
 * `before` with what was told `since`, on the day of `at`. Machines have different models, and Pi refuses a chat's model
 * once it isn't listed: so one that wasn't told of again stays for a while. A model keeps the window and efforts it told.
 */
export function learned(before: Known, since: Known, at: number): Known {
	const seen = Math.floor(at / DAY_MS) * DAY_MS;
	const known = new Map(before.models.map((one) => [one.id, one]));
	const told = new Set(since.models.map(({ id }) => id));
	const all = [
		...since.models.map((one) => {
			const efforts = one.efforts ?? known.get(one.id)?.efforts;
			return { ...one, window: one.window || (known.get(one.id)?.window ?? 0), seen, ...(efforts && { efforts }) };
		}),
		...before.models.filter((one) => !told.has(one.id) && seen - one.seen < LISTED_MS),
	];
	// One that was at work told its efforts.
	let room = MODELS_MAX - all.filter(({ efforts }) => efforts !== undefined).length;
	return {
		models: all.filter(({ efforts }) => efforts !== undefined || room-- > 0),
		window: since.window || before.window,
	};
}
