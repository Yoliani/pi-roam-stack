// The harnesses as models: one model provider in Pi whose "models" are the harnesses. A session or a subagent whose
// model is one of them is an ordinary one of Pi's, and the harness runs its turns with its own loop, tools and rules
// (`provider.ts`). Data only: every facet imports it.
//
// How a harness starts (asking before it acts, or by its own settings) is for people with Admin alone: no tick for agents
// gives it, and the worker is only told it with each request.

import {
	admin,
	arr,
	bool,
	type IdOf,
	int,
	type JsonObject,
	method,
	obj,
	oneOf,
	participant,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { type ModelId, type ModelInfo, ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";
import { HARNESS_IDS, HARNESSES, type HarnessId } from "../harnesses.ts";
import { messages } from "../messages.ts";
import { harnessesPlugin } from "../plugin.ts";

const HarnessName = oneOf(...HARNESS_IDS);

/** How many harnesses work at once in a session: what the settings offer, and at first. */
export const AT_ONCE = [1, 2, 3, 4, 6, 8] as const;
const AT_ONCE_FIRST = 3;

export const EngineSettings = obj({
	/** The harnesses started by their own settings; every other one asks before it acts. */
	unasked: arr(HarnessName),
	/** How many work at once in one session; the others wait. */
	atOnce: int({ min: 1, max: 20 }),
});
export type EngineSettings = Static<typeof EngineSettings>;

export const FIRST_SETTINGS: EngineSettings = { unasked: [], atOnce: AT_ONCE_FIRST };

export const HarnessProvider = harnessesPlugin.thing("provider", {
	implements: ModelProvider,
	version: 1,
	state: { settings: EngineSettings },
	methods: {
		/** Whether `harness` asks before it acts. */
		setAsks: method(obj({ harness: HarnessName, asks: bool() })),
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

export type HarnessProviderId = IdOf<typeof HarnessProvider>;
export const HarnessProviderId = str<HarnessProviderId>();

export const ENGINE_TYPE = "agent-harnesses" as ProviderTypeId;
export const ENGINE_API = "agent-harness";
export const PROVIDER_NAME = "Agent harnesses";

/** The variable a request carries the settings in, from the server to the request's code. */
export const SETTINGS_ENV = "PI_HARNESSES_SETTINGS";

/** The tool whose calls are the harness's own: Pi shows them, stops them and asks for them; the harness makes them. */
export const STEP_TOOL = "harness__step";

export const isHarness = (id: string): id is HarnessId => (HARNESS_IDS as readonly string[]).includes(id);

const FREE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
/** The harness keeps its own context and makes room in it itself. */
const CONTEXT_WINDOW = 1_000_000;

/** The harnesses as Pi's pickers list them. What one does without asking is in its name. */
export const modelsOf = ({ unasked }: EngineSettings): ModelInfo[] =>
	HARNESS_IDS.map((id) => {
		const { title, unasked: does, asksNothing } = HARNESSES[id];
		const isOwn = unasked.includes(id);
		const warning = isOwn && asksNothing ? " (asks nothing)" : does === "files" ? " (changes files unasked)" : "";
		return {
			model: id as string as ModelId,
			name: `${title}, its own agent${warning}`,
			reasoning: false,
			thinkingLevels: ["off"],
			contextWindow: CONTEXT_WINDOW,
			cost: FREE,
		};
	});

/** The model as pi-ai defines one. It takes text alone for now. */
export const definitionOf = ({ model, name, contextWindow }: ModelInfo): JsonObject => ({
	id: model,
	name,
	api: ENGINE_API,
	provider: ENGINE_TYPE,
	baseUrl: "process://harness",
	reasoning: false,
	input: ["text"],
	cost: { ...FREE },
	contextWindow,
	maxTokens: 64_000,
});

/** A harness asks before a step: only a person answers, under the step or in the Inbox, for this one time. */
export const HarnessQuestion = harnessesPlugin.request("question", {
	version: 1,
	input: obj({
		harness: HarnessName,
		title: str({ max: 1_100 }),
		detail: str({ max: 70_000 }),
		options: arr(obj({ id: str(), name: str(), allows: bool() })),
	}),
	answer: obj({ option: str({ max: 200 }) }),
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	// The step that asks waits for the answer itself.
	notice: false,
	title: messages.message("questionTitle"),
	describe: ({ harness, title }) => `${HARNESSES[harness].title}: ${title}`,
	waiting: "Waiting for a person to answer the harness",
});
