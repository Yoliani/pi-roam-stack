// The harnesses' model provider on the server: its one thing in Pi, its settings, and the type of the questions people
// answer.
//
// It must never become a new session's model by itself. While no default is set, Pi takes the first model of the provider
// it lists last, and lists equally near ones by their ids. So this one is kept under a key whose id sorts first, and it
// offers nothing until this Pi had a model of another provider.

import {
	bool,
	constant,
	contribute,
	type defineFacet,
	type FacetHost,
	invalid,
	method,
	obj,
	type PiRoamPrincipal,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	DEFAULT_PROMPT_CACHE,
	type ModelInfo,
	type ModelsRefreshedAt,
	PromptCache,
	SessionModels,
} from "@earendil-works/pi-roam/v1/providers";
import { makeThing, serveRequestTypes, Things, thingIdFor, thingServer } from "@earendil-works/pi-roam/v1/server";
import { ModelDefinitions, ModelRows, modelRows, setPromptCache } from "@earendil-works/pi-roam/v1/server/providers";
import { HARNESS_IDS } from "../harnesses.ts";
import { harnessesPlugin } from "../plugin.ts";
import {
	definitionOf,
	ENGINE_TYPE,
	EngineSettings,
	FIRST_SETTINGS,
	HarnessProvider,
	HarnessProviderId,
	HarnessQuestion,
	modelsOf,
	PROVIDER_NAME,
	SETTINGS_ENV,
} from "./contract.ts";

const Settings = harnessesPlugin.thingValue(HarnessProvider, "provider-settings", {
	version: 1,
	schema: obj({ settings: EngineSettings, isOffered: bool() }),
	empty: { settings: FIRST_SETTINGS, isOffered: false },
});

/** Warming would start turns of its own on the person's plan. */
const Cache = harnessesPlugin.thingValue(HarnessProvider, "provider-prompt-cache", {
	version: 1,
	schema: PromptCache,
	empty: { ...DEFAULT_PROMPT_CACHE, warm: false },
});

const Rows = harnessesPlugin.local("provider-models", {
	version: 1,
	params: { thing: HarnessProviderId },
	members: {
		rows: ModelRows,
		isOffered: bool(),
		/** Offers the harnesses from now on. */
		offer: method(),
	},
});

/** How often it is looked whether another provider has models by now. */
const LOOK_MS = 1_000;

/** How many keys are looked through: the least of their ids then sorts before any made by time, and nearly any other. */
const KEYS = 4_096;

/** The key of the provider in the Pi whose id is `pi`: always the same one there. */
export function keyIn(pi: WorkspaceId): string {
	const ids = Array.from({ length: KEYS }, (_, at) => {
		const key = `harnesses-${at}`;
		return { key, id: String(thingIdFor(pi, HarnessProvider, key)) };
	});
	return ids.reduce((least, one) => (one.id < least.id ? one : least)).key;
}

export function serveEngine(
	host: FacetHost<PiRoamPrincipal>,
	facet: Parameters<Parameters<typeof defineFacet>[0]>[1],
): void {
	serveRequestTypes(facet, [HarnessQuestion]);
	host.serve(Rows, ({ thing }, self) => {
		const kept = Settings.at(self, thing);
		return {
			rows: modelRows(
				self,
				self.derive([kept.value], ([{ settings, isOffered }]): ModelInfo[] =>
					isOffered ? modelsOf(settings) : [],
				),
			),
			isOffered: self.derive([kept.value], ([{ isOffered }]) => isOffered),
			offer: async (ctx) => {
				await kept.update((now) => ({ ...now, isOffered: true }), ctx);
				return null;
			},
		};
	});
	thingServer(host, HarnessProvider, {
		policy: { restrict: {} },
		values: [Settings, Cache],
		implement: ({ thing, self }) => {
			const kept = Settings.at(self, thing);
			const cache = Cache.at(self, thing);
			const change = (to: (now: EngineSettings) => EngineSettings, ctx: Parameters<typeof kept.update>[1]) =>
				kept.update((now) => ({ ...now, settings: to(now.settings) }), ctx);
			return {
				settings: () => self.derive([kept.value], ([{ settings }]) => settings),
				setAsks: ({ harness, asks }, ctx) =>
					change(
						(now) => ({
							...now,
							unasked: HARNESS_IDS.filter((id) => (id === harness ? !asks : now.unasked.includes(id))),
						}),
						ctx,
					),
				setAtOnce: ({ atOnce }, ctx) => change((now) => ({ ...now, atOnce }), ctx),
				info: constant({
					providerType: ENGINE_TYPE,
					providerName: PROVIDER_NAME,
					method: "oauth" as const,
					status: "signedIn" as const,
					catalog: { kind: "listed" as const },
				}),
				models: self.list("models", self.get(Rows, { thing }).rows).value,
				// Each harness signs in by itself: nothing secret passes through Pi.
				authorize: async () => ({
					auth: { apiKey: "external-process" },
					env: { [SETTINGS_ENV]: JSON.stringify(kept.value.value.settings) },
					source: "the harness's own sign-in",
				}),
				signInAgain: async () => {
					throw invalid("args", "harnesses: each harness signs in by its own command, in a terminal");
				},
				modelsRefreshedAt: constant<ModelsRefreshedAt>({ kind: "none" }),
				refreshModels: async () => null,
				promptCache: cache.value,
				setPromptCache: (changed, ctx) => setPromptCache(cache, changed, ctx),
			};
		},
	});
	facet.contribute(ModelDefinitions, [
		{
			kind: HarnessProvider.name,
			definition: async (_thing, model) => {
				const found = modelsOf(FIRST_SETTINGS).find((one) => one.model === model);
				return found === undefined ? undefined : definitionOf(found);
			},
		},
	]);
	contribute(host, harnessesPlugin.id("ensure-provider"), (self) => {
		self.onLive(async (ctx) => {
			const things = await ctx.get(Things, {});
			const pi = await things.pi({}, ctx);
			const by = { kind: "plugin" as const, plugin: harnessesPlugin.name };
			const made = { workspace: pi, name: PROVIDER_NAME, input: {}, by, key: keyIn(pi) };
			const { thing } = await makeThing(things, HarnessProvider, made, ctx);
			const offers = await ctx.get(Rows, { thing });
			if (offers.isOffered.value) return;
			const models = await ctx.get(SessionModels, { workspace: pi, agents: "new" });
			for (;;) {
				const others = (await models.list!({}, ctx)).filter((row) => row.provider !== (thing as string));
				if (others.some((row) => row.models.length > 0)) return void (await offers.offer(ctx));
				await new Promise((resolve) => setTimeout(resolve, LOOK_MS).unref());
				ctx.abortSignal?.throwIfAborted();
			}
		});
	});
}
