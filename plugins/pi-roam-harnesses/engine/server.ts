// SPIKE. The harnesses' model provider on the server: its fixed models, and the type of the questions people answer.

import { constant, type defineFacet, type FacetHost, invalid, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { DEFAULT_PROMPT_CACHE, type ModelsRefreshedAt, PromptCache } from "@earendil-works/pi-roam/v1/providers";
import { serveRequestTypes, thingServer } from "@earendil-works/pi-roam/v1/server";
import { ModelDefinitions, ModelRows, modelRows, setPromptCache } from "@earendil-works/pi-roam/v1/server/providers";
import { harnessesPlugin } from "../plugin.ts";
import { definitionOf, ENGINE_MODELS, ENGINE_TYPE, HarnessEngines, HarnessQuestion } from "./contract.ts";

const Rows = harnessesPlugin.local("engine-models", { version: 1, params: {}, members: { rows: ModelRows } });

/** Warming would start turns of its own on the person's plan. */
const Cache = harnessesPlugin.thingValue(HarnessEngines, "engine-prompt-cache", {
	version: 1,
	schema: PromptCache,
	empty: { ...DEFAULT_PROMPT_CACHE, warm: false },
});

export function serveEngines(
	host: FacetHost<PiRoamPrincipal>,
	facet: Parameters<Parameters<typeof defineFacet>[0]>[1],
): void {
	serveRequestTypes(facet, [HarnessQuestion]);
	host.serve(Rows, (_params, self) => ({ rows: modelRows(self, constant([...ENGINE_MODELS])) }));
	thingServer(host, HarnessEngines, {
		values: [Cache],
		implement: ({ thing, self }) => {
			const cache = Cache.at(self, thing);
			return {
				info: constant({
					providerType: ENGINE_TYPE,
					providerName: "Agent harnesses",
					method: "oauth" as const,
					status: "signedIn" as const,
					catalog: { kind: "listed" as const },
				}),
				models: self.list("models", self.get(Rows, {}).rows).value,
				authorize: async () => ({ auth: { apiKey: "external-process" }, source: "the harness's own sign-in" }),
				signInAgain: async () => {
					throw invalid("args", "harnesses: each harness signs in by its own command");
				},
				modelsRefreshedAt: constant<ModelsRefreshedAt>({ kind: "none" }),
				refreshModels: async () => null,
				promptCache: cache.value,
				setPromptCache: (change, ctx) => setPromptCache(cache, change, ctx),
			};
		},
	});
	facet.contribute(ModelDefinitions, [
		{
			kind: HarnessEngines.name,
			definition: async (_thing, model) => {
				const found = ENGINE_MODELS.find((one) => one.model === model);
				return found === undefined ? undefined : definitionOf(found);
			},
		},
	]);
}
