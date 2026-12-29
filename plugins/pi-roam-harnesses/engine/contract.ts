// The harnesses as models: one model provider in Pi whose "models" are the harnesses. A session or a subagent whose
// model is one of them is an ordinary one of Pi's, and the harness runs its turns with its own loop, tools and rules
// (`provider.ts`). Data only: every facet imports it.
//
// What new chats start with (`EngineSettings.levels`) is for people with Admin alone, and what one chat has for people who
// configure it (`permissions.ts`): no tick for agents gives either.

import {
	admin,
	arr,
	bool,
	type IdOf,
	int,
	type JsonObject,
	method,
	nul,
	obj,
	oneOf,
	participant,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { THINKING_LEVELS, type ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import { type ModelId, type ModelInfo, ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";
import { CONVERSATION_IDS, HARNESS_ID_MAX, HARNESS_IDS, HARNESSES, type HarnessId } from "../harnesses.ts";
import { FIRST_LEVEL, Level } from "../levels.ts";
import { messages } from "../messages.ts";
import { harnessesPlugin } from "../plugin.ts";
import { type Known, UNKNOWN } from "./now.ts";

/** Any name: the harnesses are no part of the schema, so another one changes no version. */
const HarnessName = str<HarnessId>({ max: HARNESS_ID_MAX });

/** How many harnesses work at once in a session: what the settings offer; 0: no limit. */
export const AT_ONCE = [0, 1, 2, 3, 4, 6, 8] as const;

export const EngineSettings = obj({
	/** What new chats and new subagents start with, by harness, where an Admin chose; every other one: `FIRST_LEVEL`. */
	levels: arr(obj({ harness: HarnessName, level: Level })),
	/** How many work at once in one session, the others wait; 0: no limit. */
	atOnce: int({ min: 0, max: 20 }),
	/** Whether a harness that a chat works on may start others beside it. */
	leads: bool(),
});
export type EngineSettings = Static<typeof EngineSettings>;

export const FIRST_SETTINGS: EngineSettings = { levels: [], atOnce: 0, leads: true };

export const levelFor = ({ levels }: EngineSettings, harness: HarnessId): Level =>
	levels.find((one) => one.harness === harness)?.level ?? FIRST_LEVEL;

/** `settings` with `level` for the new chats of `harness`. */
export const withLevel = (settings: EngineSettings, harness: HarnessId, level: Level): EngineSettings => ({
	...settings,
	levels: [...settings.levels.filter((one) => one.harness !== harness), { harness, level }],
});

/** 0.8.0: no harness started others. */
export const EngineSettingsV3 = obj({
	levels: arr(obj({ harness: HarnessName, level: Level })),
	atOnce: int({ min: 0, max: 20 }),
});
/** For a holder of then, such as a page still open over the update. */
export const settingsForV3 = ({ levels, atOnce }: EngineSettings): Static<typeof EngineSettingsV3> => ({
	levels,
	atOnce,
});

/** Until the 0.8.0 that has levels: `unasked`, the harnesses started by their own settings; every other one asked first. */
export const EngineSettingsV2 = obj({ unasked: arr(HarnessName), atOnce: int({ min: 1, max: 20 }) });
export type EngineSettingsV2 = Static<typeof EngineSettingsV2>;
/** How many worked at once then, until somebody changed it. */
const AT_ONCE_THEN = 3;

/** What somebody had set stays; what was so by itself is as it is now by itself. */
export const settingsFromV2 = ({ unasked, atOnce }: EngineSettingsV2): EngineSettings => ({
	levels: unasked.map((harness) => ({ harness, level: "own" })),
	atOnce: atOnce === AT_ONCE_THEN ? 0 : atOnce,
	leads: FIRST_SETTINGS.leads,
});

/** For a holder of then, such as a page still open over the update. */
export const settingsForV2 = ({ levels, atOnce }: EngineSettings): EngineSettingsV2 => ({
	unasked: levels.flatMap(({ harness, level }) => (level === "own" ? [harness] : [])),
	atOnce: atOnce === 0 ? 20 : atOnce,
});

/** As version 1 named them: its four. */
const FirstName = oneOf(...CONVERSATION_IDS);

const HarnessProviderV1 = harnessesPlugin.thing("provider", {
	implements: ModelProvider,
	version: 1,
	state: { settings: obj({ unasked: arr(FirstName), atOnce: int({ min: 1, max: 20 }) }) },
	methods: {
		/** Whether `harness` asks before it acts. */
		setAsks: method(obj({ harness: FirstName, asks: bool() })),
		setAtOnce: method(obj({ atOnce: int({ min: 1, max: 20 }) })),
	},
	ticks: {
		look: { label: messages.message("tickLook"), for: "people", gives: ["settings"], atLeast: viewer },
		rules: {
			label: messages.message("tickRules"),
			for: "people",
			gives: ["look", "setAsks", "setAtOnce"],
			atLeast: admin,
		},
	},
	input: obj({}),
});

/** Version 2: any harness's name. */
export const HarnessProviderV2 = HarnessProviderV1.evolve((e) =>
	e.state("settings", EngineSettingsV2).method("setAsks", obj({ harness: HarnessName, asks: bool() }), nul()),
);

/** Version 3: how much each may do in a new chat, and no limit at once. */
export const HarnessProviderV3 = HarnessProviderV2.evolve(
	(e) =>
		e
			.state("settings", EngineSettingsV3)
			.method("setAtOnce", obj({ atOnce: int({ min: 0, max: 20 }) }), nul())
			.addMethod("setLevel", obj({ harness: HarnessName, level: Level }), nul())
			.addTick("levels", { label: messages.message("tickLevels"), gives: ["look", "setLevel"] }),
	{ for: { levels: "people" }, atLeast: { levels: admin } },
);

/** Version 4: whether a harness may start others. */
export const HarnessProvider = HarnessProviderV3.evolve(
	(e) =>
		e
			.state("settings", EngineSettings)
			.addMethod("setLeads", obj({ leads: bool() }), nul())
			.addTick("leading", { label: messages.message("tickLeading"), gives: ["look", "setLeads"] }),
	{ for: { leading: "people" }, atLeast: { leading: admin } },
);

export type HarnessProviderId = IdOf<typeof HarnessProvider>;
export const HarnessProviderId = str<HarnessProviderId>();

export const ENGINE_TYPE = "agent-harnesses" as ProviderTypeId;
export const ENGINE_API = "agent-harness";
export const PROVIDER_NAME = "Agent harnesses";

/** What a request carries of them, with the machine Pi runs on; `""`: not known. */
export type CarriedSettings = EngineSettings & { readonly device: string };
/** The variable it carries that in, from the server to the request's code. */
export const SETTINGS_ENV = "PI_HARNESSES_SETTINGS";

/** The tool whose calls are the harness's own: Pi shows them, stops them and asks for them; the harness makes them. */
export const STEP_TOOL = "harness__step";

/** The harness a model's id names: `codex`, with the model it has by itself, or `codex/<one of its own models>`. */
export function harnessIn(model: string): HarnessId | undefined {
	const [name] = model.split("/", 1);
	return HARNESS_IDS.find((id) => id === name);
}

/** What a model's id says after the harness: one of its own models, and a speed after a `+`. */
const chosenIn = (model: string): readonly [string, string] => {
	const at = model.indexOf("/");
	const own = at < 0 ? "" : model.slice(at + 1);
	const speed = /\+([a-z]{2,20})$/.exec(own)?.[1] ?? "";
	return speed === "" ? [own, ""] : [own.slice(0, -speed.length - 1), speed];
};

/** The harness's own model in a model's id; `""`: the one it has by itself. */
export const ownModelIn = (model: string): string => chosenIn(model)[0];

/** The speed in a model's id (`codex/<model>+fast`), so it goes wherever a choice of a model does; `""`: the normal one. */
export const speedIn = (model: string): string => chosenIn(model)[1];

/** `model` at `speed`; `""`: the normal one. */
export const atSpeed = (model: string, speed: string): ModelId => {
	const now = speedIn(model);
	const plain = now === "" ? model : model.slice(0, -now.length - 1);
	return (speed === "" ? plain : `${plain}+${speed}`) as ModelId;
};

const FREE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
/** Its context's size until it tells one. It makes room in it itself. */
const CONTEXT_WINDOW = 1_000_000;

/** What this Pi knows of each harness. */
export type KnownOf = Partial<Readonly<Record<HarnessId, Known>>>;

/** The harnesses as Pi's pickers list them, each with its own models. What one does without asking is in its name. */
export const modelsOf = (settings: EngineSettings, known: KnownOf = {}): ModelInfo[] =>
	HARNESS_IDS.flatMap((id) => {
		const { title, starts } = HARNESSES[id];
		const level = levelFor(settings, id);
		const isBypass = level === "bypass" || (level === "own" && starts.bypass.mode === undefined);
		const warning = isBypass
			? " (asks nothing)"
			: level !== "own" && starts[level]?.unasked === "files"
				? " (changes files unasked)"
				: "";
		const { models, window, old } = known[id] ?? UNKNOWN;
		const itself: ModelInfo = {
			model: id as string as ModelId,
			name: `${title}, its own agent${warning}`,
			reasoning: false,
			thinkingLevels: ["off"],
			contextWindow: window || CONTEXT_WINDOW,
			cost: FREE,
		};
		const row = (own: string, name: string, levels: readonly ThinkingLevel[], size: number): ModelInfo => ({
			...itself,
			model: `${id}/${own}` as ModelId,
			// Pi lists them by name: so each stands after its harness.
			name: `${itself.name}: ${name}`,
			...(levels.length > 0 && { reasoning: true, thinkingLevels: [...levels] }),
			contextWindow: size || CONTEXT_WINDOW,
		});
		const rows = models.flatMap((one) => [
			row(one.id, one.name, one.efforts ?? [], one.window),
			// A speed is a model of its own to Pi: its choices have no place for one.
			...(one.speeds ?? []).map((speed) =>
				row(`${one.id}+${speed.id}`, `${one.name} · ${speed.name}`, speed.efforts, one.window),
			),
		]);
		const listed = new Set(rows.map(({ model }) => String(model)));
		const kept = old.filter((one) => !listed.has(`${id}/${one.id}`));
		return [itself, ...rows, ...kept.map((one) => row(one.id, one.name, [], 0))];
	});

/** What `known` tells of the efforts of `model`; `undefined`: nothing. */
export function effortsOf(model: string, known: KnownOf): readonly ThinkingLevel[] | undefined {
	const harness = harnessIn(model);
	const own = harness && known[harness]?.models.find(({ id }) => id === ownModelIn(model));
	const speed = speedIn(model);
	return speed === "" ? own?.efforts : own?.speeds?.find(({ id }) => id === speed)?.efforts;
}

/** As pi-ai reads a model's efforts: `null` for one it hasn't. */
const levelMap = (efforts: readonly ThinkingLevel[]): JsonObject =>
	Object.fromEntries(THINKING_LEVELS.map((level) => [level, efforts.includes(level) ? level : null]));

/**
 * The model as pi-ai defines one, also one of a harness that wasn't told of: only the harness knows whether it has it. With
 * its `efforts` Pi asks for the one its picker shows. Its window is kept out of Pi's hands, which would make room in it.
 */
export const definitionOf = (
	model: ModelId,
	harness: HarnessId,
	efforts: readonly ThinkingLevel[] | undefined,
): JsonObject => ({
	id: model,
	name: ownModelIn(model) || HARNESSES[harness].title,
	api: ENGINE_API,
	provider: ENGINE_TYPE,
	baseUrl: "process://harness",
	reasoning: ownModelIn(model) !== "" && efforts?.length !== 0,
	thinkingLevelMap: efforts === undefined ? { xhigh: "xhigh", max: "max" } : levelMap(efforts),
	input: ["text", "image"],
	cost: { ...FREE },
	contextWindow: CONTEXT_WINDOW,
	maxTokens: 64_000,
});

/** One field of what a harness asks: a text, a number, one or many of its options, or yes and no. */
export const Field = obj({
	id: str({ max: 200 }),
	title: str({ max: 1_000 }),
	about: str({ max: 4_000 }),
	kind: oneOf("text", "number", "one", "many", "yes"),
	options: arr(obj({ value: str({ max: 1_000 }), name: str({ max: 1_000 }), about: str({ max: 2_000 }) })),
	isNeeded: bool(),
	/** What it proposes. */
	first: arr(str({ max: 4_000 })),
});
export type Field = Static<typeof Field>;
export const Given = obj({ id: str({ max: 200 }), values: arr(str({ max: 20_000 })) });
export type Given = Static<typeof Given>;

/** How much of what it asks stands in the question's heading. */
export const HEADING_MAX = 300;

/** A harness asks for more than a yes: only a person answers, as with a step. */
export const HarnessFields = harnessesPlugin.request("fields", {
	version: 1,
	input: obj({ harness: HarnessName, title: str({ max: 20_000 }), fields: arr(Field) }),
	answer: obj({ isAnswered: bool(), given: arr(Given) }),
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	title: messages.message("fieldsTitle"),
	describe: ({ harness, title }) => `${HARNESSES[harness].title}: ${title.slice(0, HEADING_MAX)}`,
	waiting: "Waiting for a person to answer the harness",
});

const QuestionInput = obj({
	harness: HarnessName,
	title: str({ max: 1_100 }),
	detail: str({ max: 70_000 }),
	options: arr(obj({ id: str(), name: str(), allows: bool() })),
});
const QuestionAnswer = obj({ option: str({ max: 200 }) });

/** A harness asks before a step: only a person answers, under the step or in the Inbox, for this one time. */
export const HarnessQuestion = harnessesPlugin.request("question", {
	// Version 1 knew four harnesses by name; what it kept reads the same.
	version: 2,
	migrate: {
		input: (old) => old as Static<typeof QuestionInput>,
		answer: (old) => old as Static<typeof QuestionAnswer>,
	},
	input: QuestionInput,
	answer: QuestionAnswer,
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	// The step that asks waits for the answer itself.
	notice: false,
	title: messages.message("questionTitle"),
	describe: ({ harness, title }) => `${HARNESSES[harness].title}: ${title}`,
	waiting: "Waiting for a person to answer the harness",
});
