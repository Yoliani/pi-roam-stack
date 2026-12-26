import { bool, constant, defineFacet, invalid, PluginError } from "@earendil-works/pi-roam/v1";
import { DEFAULT_PROMPT_CACHE, type ModelsRefreshedAt } from "@earendil-works/pi-roam/v1/providers";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ModelDefinitions, ModelRows, modelInfo, modelRows } from "@earendil-works/pi-roam/v1/server/providers";
import { KEY, MODELS, ScriptedProvider, TYPE, testModels } from "./contract.ts";

const Rows = testModels.local("rows", { version: 1, params: {}, members: { rows: ModelRows } });
const Configured = testModels.thingValue(ScriptedProvider, "configured", { version: 1, schema: bool(), empty: false });
const refuse = async () => {
	throw invalid("args", "test.models: not here");
};

export default defineFacet((host, self) => {
	host.serve(Rows, (_params, object) => ({
		rows: modelRows(object, constant(MODELS.map((model) => modelInfo(model as never)))),
	}));
	thingServer(host, ScriptedProvider, {
		values: [Configured],
		making: async ({ thing, input }, ctx) => {
			await Configured.start(thing, input.configured ?? false, ctx);
		},
		implement: ({ self: object, thing }) => {
			const configured = Configured.at(object, thing).value;
			return {
				info: constant({
					providerType: TYPE,
					providerName: "Scripted",
					method: "api_key" as const,
					status: "signedIn" as const,
					catalog: { kind: "listed" as const },
				}),
				models: object.list("models", object.get(Rows, {}).rows).value,
				authorize: async ({ revision }) => {
					// As Pi's own providers refuse it.
					if (configured.value && revision === undefined)
						throw new PluginError("pi.providers.needs-model" as never, "providers: it is configured");
					return { auth: { apiKey: KEY } };
				},
				signInAgain: refuse,
				modelsRefreshedAt: constant<ModelsRefreshedAt>({ kind: "none" }),
				refreshModels: refuse,
				promptCache: constant(DEFAULT_PROMPT_CACHE),
				setPromptCache: refuse,
			};
		},
	});
	self.contribute(ModelDefinitions, [
		{ kind: ScriptedProvider.name, definition: async (_thing, id) => MODELS.find((model) => model.id === id) },
	]);
});
