// SPIKE. The harnesses as models: one model provider, seeded in Pi, whose "models" are the harnesses. A session or a
// subagent whose model is one of them is an ordinary one of Pi's; its turns are run by the harness (`worker.ts`).

import { arr, bool, type JsonObject, obj, oneOf, participant, str } from "@earendil-works/pi-roam/v1";
import { type ModelId, type ModelInfo, ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";
import { HARNESS_IDS, HARNESSES, type HarnessId } from "../harnesses.ts";
import { messages } from "../messages.ts";
import { harnessesPlugin } from "../plugin.ts";

/** The model provider: one thing in Pi. */
export const HarnessEngines = harnessesPlugin.thing("engines", {
	implements: ModelProvider,
	version: 1,
	ticks: {},
	seed: { name: "Agent harnesses", input: {} },
});

export const ENGINE_TYPE = "agent-harnesses" as ProviderTypeId;
export const ENGINE_API = "agent-harness";

/** The tool whose calls are the harness's own: Pi shows them, stops them and asks for them; the harness ran them. */
export const STEP_TOOL = "harness__step";

const FREE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
/** The harness keeps its own context and compacts it itself: Pi must not. */
const CONTEXT_WINDOW = 1_000_000;

export const ENGINE_MODELS: readonly ModelInfo[] = HARNESS_IDS.map((id) => ({
	model: id as string as ModelId,
	name: `${HARNESSES[id].title} (its own agent)`,
	reasoning: false,
	thinkingLevels: ["off"],
	contextWindow: CONTEXT_WINDOW,
	cost: FREE,
}));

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

export const isHarness = (id: string): id is HarnessId => (HARNESS_IDS as readonly string[]).includes(id);

/** A harness asks to do something: only a person answers, on the call's card or in the Inbox. */
export const HarnessQuestion = harnessesPlugin.request("question", {
	version: 1,
	input: obj({
		harness: oneOf(...HARNESS_IDS),
		title: str({ max: 1_000 }),
		detail: str({ max: 70_000 }),
		options: arr(obj({ id: str(), name: str(), allows: bool() })),
	}),
	answer: obj({ option: str({ max: 200 }) }),
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	title: messages.message("questionTitle"),
	describe: ({ harness, title }) => `${HARNESSES[harness].title}: ${title}`,
	waiting: "Waiting for a person to answer the harness",
});
