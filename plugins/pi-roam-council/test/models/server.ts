import { constant, defineFacet, invalid, str } from "@earendil-works/pi-roam/v1";
import { DEFAULT_PROMPT_CACHE, type ModelsRefreshedAt } from "@earendil-works/pi-roam/v1/providers";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ModelDefinitions, ModelRows, modelInfo, modelRows } from "@earendil-works/pi-roam/v1/server/providers";
import { FOLDER_ENV, KEY, MODELS, ScriptedProvider, TYPE, testModels } from "./contract.ts";

const Rows = testModels.local("rows", { version: 1, params: {}, members: { rows: ModelRows } });
const Folder = testModels.thingValue(ScriptedProvider, "folder", { version: 1, schema: str(), empty: "" });
const refuse = async () => {
	throw invalid("args", "test.models: not here");
};

export default defineFacet((host, self) => {
	host.serve(Rows, (_params, object) => ({
		rows: modelRows(object, constant(MODELS.map((model) => modelInfo(model as never)))),
	}));
	thingServer(host, ScriptedProvider, {
		values: [Folder],
		making: async ({ thing, input }, ctx) => {
			await Folder.start(thing, input.folder, ctx);
		},
		implement: ({ self: object, thing }) => {
			const folder = Folder.at(object, thing).value;
			return {
				info: constant({
					providerType: TYPE,
					providerName: "Scripted",
					method: "api_key" as const,
					status: "signedIn" as const,
					catalog: { kind: "listed" as const },
				}),
				models: object.list("models", object.get(Rows, {}).rows).value,
				authorize: async () => ({ auth: { apiKey: KEY }, env: { [FOLDER_ENV]: folder.value } }),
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
