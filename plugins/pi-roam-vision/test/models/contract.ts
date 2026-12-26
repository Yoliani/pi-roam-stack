// A model provider for the tests: `blind` can't see and calls the tool the last message asks for; the others see, and
// answer by the question's first word (`worker.ts`).

import { bool, editor, obj, opt, plugin } from "@earendil-works/pi-roam/v1";
import { type ModelId, ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";

export const testModels = plugin("test.models");

export const ScriptedProvider = testModels.thing("scripted", {
	implements: ModelProvider,
	version: 2,
	make: { atLeast: editor, for: "people" },
	ticks: {},
	/** `configured`: with connection settings of its own, as a built-in provider may have. */
	input: obj({ configured: opt(bool()) }),
});

/** The key its requests go out with, which no error may show. */
export const KEY = "sk-scripted-0123456789";

/** What a look costs, in dollars. */
export const COST = 0.0042;

export const TYPE = "scripted" as ProviderTypeId;

const model = (id: string, name: string, sees: boolean, input: number, output: number) => ({
	id: id as ModelId,
	name,
	api: "faux",
	provider: TYPE,
	baseUrl: "http://localhost:0",
	// The plan's thinks, and can't be told not to.
	...(id === "eyes-plan" ? { reasoning: true, thinkingLevelMap: { off: null, minimal: null } } : { reasoning: false }),
	input: sees ? ["text", "image"] : ["text"],
	cost: { input, output, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 128_000,
	maxTokens: 16_384,
});

export const MODELS = [
	model("blind", "Blind 1", false, 0.5, 1),
	model("eyes-mini", "Eyes Mini", true, 0.1, 0.5),
	model("eyes-pro", "Eyes Pro", true, 2, 10),
	model("eyes-max", "Eyes Max", true, 10, 50),
	model("eyes-plan", "Eyes Plan", true, 0, 0),
];
