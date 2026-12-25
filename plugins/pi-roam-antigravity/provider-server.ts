// The model provider on the server: its one thing in Pi, and the models `agy acp` offers the account, read when the
// plugin starts and at each Refresh. `agy` owns the sign-in: `authorize` hands out a placeholder.

import {
	arr,
	contribute,
	type defineFacet,
	epochNow,
	type FacetHost,
	int,
	type JsonValue,
	method,
	obj,
	type PiRoamPrincipal,
	PluginError,
	type Problem,
	str,
	unknown,
} from "@earendil-works/pi-roam/v1";
import {
	DEFAULT_PROMPT_CACHE,
	ModelCatalog,
	ModelId,
	ModelsRefreshedAt,
	PromptCache,
} from "@earendil-works/pi-roam/v1/providers";
import { makeThing, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import {
	ModelDefinitions,
	ModelRows,
	modelDefinition,
	modelInfo,
	modelRows,
	setPromptCache,
} from "@earendil-works/pi-roam/v1/server/providers";
import { explained } from "./agy/acp.ts";
import { modelOf, type OfferedModel, offeredModels } from "./agy/model.ts";
import { ANTIGRAVITY_PROVIDER, AntigravityProvider } from "./contract.ts";
import { messages } from "./messages.ts";
import { antigravityPlugin } from "./plugin.ts";

const NAME = "Antigravity";

/** What `agy` answered last. */
type Read = {
	readonly models: OfferedModel[];
	readonly refreshedAt: ModelsRefreshedAt;
	readonly catalog: ModelCatalog;
};

/** The account's models as last read. */
export const AntigravityCatalog = antigravityPlugin.local("catalog", {
	version: 1,
	params: {},
	members: {
		models: arr(obj({ id: str(), name: str(), contextWindow: int(), levels: arr(str()) })),
		rows: ModelRows,
		catalog: ModelCatalog,
		refreshedAt: ModelsRefreshedAt,
		definition: method(obj({ model: ModelId }), unknown()),
		refresh: method(obj({})),
	},
});

/** Warming would send turns of its own against the plan's quota: off. */
const Cache = antigravityPlugin.thingValue(AntigravityProvider, "prompt-cache", {
	version: 1,
	schema: PromptCache,
	empty: { ...DEFAULT_PROMPT_CACHE, warm: false },
});

function refusal(key: "notListed" | "signInAgain", details: string): PluginError {
	const problem: Problem = { message: messages.message(key), details };
	return new PluginError(antigravityPlugin.id("problem"), `antigravity: ${key} ${details}`.trim(), problem);
}

export function serveProvider(
	host: FacetHost<PiRoamPrincipal>,
	facet: Parameters<Parameters<typeof defineFacet>[0]>[1],
): void {
	host.serve(AntigravityCatalog, (_params, self) => {
		const read = self.writable<Read>({ models: [], refreshedAt: { kind: "none" }, catalog: { kind: "listed" } });
		/** Reads the models now; a failed read keeps those read before. */
		const refresh = async (signal: AbortSignal | undefined): Promise<Read> => {
			let next: Read;
			try {
				const models = await offeredModels(signal);
				next = { models, refreshedAt: { kind: "refreshed", at: epochNow() }, catalog: { kind: "listed" } };
			} catch (error) {
				signal?.throwIfAborted();
				const details = explained(error).slice(0, 2_000);
				const catalog = { kind: "failed" as const, message: messages.message("notListed"), details };
				next = { ...read.value, catalog };
			}
			signal?.throwIfAborted();
			read.set(next);
			return next;
		};
		self.onLive(async (ctx) => {
			// A failed read is in the catalog; the plugin's end cuts it.
			await refresh(ctx.abortSignal).catch(() => {});
		});
		const sources = [read] as const;
		return {
			models: self.derive(sources, ([{ models }]) => models),
			rows: modelRows(
				self,
				self.derive(sources, ([{ models }]) => models.map((one) => modelInfo(modelOf(one)))),
			),
			catalog: self.derive(sources, ([{ catalog }]) => catalog),
			refreshedAt: self.derive(sources, ([{ refreshedAt }]) => refreshedAt),
			definition: async ({ model }) => {
				const found = read.value.models.find(({ id }) => id === model);
				return found === undefined ? null : modelDefinition(modelOf(found));
			},
			refresh: async (_args, ctx) => {
				const { catalog } = await refresh(ctx.abortSignal);
				if (catalog.kind === "failed") throw refusal("notListed", catalog.details);
				return null;
			},
		};
	});
	thingServer(host, AntigravityProvider, {
		policy: { restrict: {} },
		values: [Cache],
		implement: ({ thing, self }) => {
			const offered = self.get(AntigravityCatalog, {});
			const cache = Cache.at(self, thing);
			return {
				info: self.derive([offered.models, offered.catalog], ([models, catalog]) => ({
					providerType: ANTIGRAVITY_PROVIDER,
					providerName: NAME,
					method: "oauth" as const,
					status: models.length > 0 ? ("signedIn" as const) : ("signInAgain" as const),
					catalog,
				})),
				models: self.list("models", offered.rows).value,
				authorize: async () => {
					const { value } = offered.catalog;
					if (offered.models.value.length === 0)
						throw refusal("notListed", value.kind === "failed" ? value.details : "");
					return { auth: { apiKey: "external-process" }, source: "Antigravity CLI" };
				},
				signInAgain: async () => {
					throw refusal("signInAgain", "");
				},
				modelsRefreshedAt: self.derive([offered.refreshedAt], ([at]) => at),
				refreshModels: (_args, ctx) => offered.refresh({}, ctx),
				promptCache: cache.value,
				setPromptCache: (change, ctx) => setPromptCache(cache, change, ctx),
			};
		},
	});
	facet.contribute(ModelDefinitions, [
		{
			kind: AntigravityProvider.name,
			definition: async (_provider, model, ctx) => {
				const found = await (await ctx.get(AntigravityCatalog, {})).definition({ model }, ctx);
				return (found ?? undefined) as JsonValue | undefined;
			},
		},
	]);
	// The one thing, in Pi, by its key: a delete and a start make the same again.
	contribute(host, antigravityPlugin.id("ensure-provider"), (self) => {
		self.onLive(async (ctx) => {
			const things = await ctx.get(Things, {});
			const by = { kind: "plugin" as const, plugin: antigravityPlugin.name };
			const made = { workspace: await things.pi({}, ctx), name: NAME, input: {}, by, key: "antigravity" };
			await makeThing(things, AntigravityProvider, made, ctx);
		});
	});
}
