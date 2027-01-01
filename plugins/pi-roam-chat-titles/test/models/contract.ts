// A model provider for the tests: it answers a chat with "ok" and a title request as the chat's words say (`worker.ts`).

import { editor, obj, plugin } from "@earendil-works/pi-roam/v1";
import { type ModelId, ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";

export const testModels = plugin("test.models");

export const ScriptedProvider = testModels.thing("scripted", {
	implements: ModelProvider,
	version: 1,
	make: { atLeast: editor, for: "people" },
	ticks: {},
	input: obj({}),
});

export const TYPE = "scripted" as ProviderTypeId;

const model = (id: string, name: string) => ({
	id: id as ModelId,
	name,
	api: "faux",
	provider: TYPE,
	baseUrl: "http://localhost:0",
	reasoning: false,
	input: ["text"],
	cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 },
	contextWindow: 128_000,
	maxTokens: 16_384,
});

export const MODELS = [model("chat", "Chat 1"), model("namer", "Namer 1")];
