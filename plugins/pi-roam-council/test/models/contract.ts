// A model provider for the tests, on pi-ai's faux provider: its models answer as `rules.json` in the test's folder says
// and write each request down in `calls.jsonl` there, since they run in a session's worker, a process of its own.

import { editor, obj, plugin, str } from "@earendil-works/pi-roam/v1";
import { type ModelId, ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";

export const testModels = plugin("test.models");

export const ScriptedProvider = testModels.thing("scripted", {
	implements: ModelProvider,
	version: 2,
	make: { atLeast: editor, for: "people" },
	ticks: {},
	input: obj({ folder: str() }),
});

export const TYPE = "scripted" as ProviderTypeId;
export const KEY = "sk-scripted-0123456789";
export const FOLDER_ENV = "SCRIPTED_FOLDER";

/** The first that fits a request answers it: `when`, words its prompt has. */
export type Rule = {
	readonly model?: string;
	readonly when?: string;
	readonly answer?: string;
	readonly error?: string;
	/** How long it takes, in ms. */
	readonly ms?: number;
	readonly cost?: number;
};

/** What a model was sent, and how that went. */
export type Logged = {
	readonly model: string;
	readonly event: "asked" | "answered" | "ended";
	readonly at: number;
	readonly system: string;
	readonly prompt: string;
	readonly tools: number;
	readonly thinking: string;
};

const model = (id: string, name: string, input: number, output: number) => ({
	id: id as ModelId,
	name,
	api: "faux",
	provider: TYPE,
	baseUrl: "http://localhost:0",
	reasoning: id === "larch",
	input: ["text"],
	cost: { input, output, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 128_000,
	maxTokens: 32_000,
});

export const MODELS = [
	model("larch", "Larch 4", 3, 15),
	model("heron", "Heron Pro", 1, 5),
	model("quartz", "Quartz Mini", 0, 0),
	model("tide", "Tide 2", 2, 8),
];
