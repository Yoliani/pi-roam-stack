// The harnesses' model provider on the server: its one thing in Pi, its settings, and the type of the questions people
// answer.
//
// It must never become a new session's model by itself. While no default is set, Pi takes the first model of the provider
// it lists last, and lists equally near ones by their ids. So this one is kept under a key whose id sorts first, and it
// offers nothing until this Pi had a model of another provider.

import {
	allow,
	arr,
	bool,
	constant,
	contribute,
	type defineFacet,
	deny,
	type EpochMs,
	type FacetHost,
	int,
	invalid,
	map,
	obj,
	type PiRoamPrincipal,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import {
	DEFAULT_PROMPT_CACHE,
	type ModelInfo,
	type ModelsRefreshedAt,
	PromptCache,
	SessionModels,
} from "@earendil-works/pi-roam/v1/providers";
import { makeThing, OneThing, serveRequestTypes, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { ModelDefinitions, modelRows, setPromptCache } from "@earendil-works/pi-roam/v1/server/providers";
import { CONVERSATION_IDS, HARNESS_ID_MAX, type HarnessId } from "../harnesses.ts";
import { harnessesPlugin } from "../plugin.ts";
import {
	type CarriedSettings,
	definitionOf,
	ENGINE_TYPE,
	type EngineSettings,
	EngineSettingsV2,
	EngineSettingsV3,
	effortsOf,
	FIRST_SETTINGS,
	HarnessFields,
	HarnessProvider,
	type HarnessProviderId,
	HarnessQuestion,
	harnessIn,
	type KnownOf,
	modelsOf,
	PROVIDER_NAME,
	SETTINGS_ENV,
	settingsForV2,
	settingsForV3,
	settingsFromV2,
	withLevel,
} from "./contract.ts";
import { fromV1, fromV2, type KeptV1, type KeptV2 as KeptV2OfModels } from "./known-old.ts";
import { Lists, piOf } from "./lists-server.ts";
import { HarnessModels, Known, learned, UNKNOWN } from "./now.ts";
import { Kept, keyIn, Rows } from "./rows.ts";

/** Until the 0.8.0 that has levels. */
const KeptV2 = obj({ settings: EngineSettingsV2, isOffered: bool() });
/** 0.8.0's. */
const KeptV3 = obj({
	settings: EngineSettingsV3,
	isOffered: bool(),
	since: int({ min: 0 }),
	before: arr(str<HarnessId>({ max: HARNESS_ID_MAX })),
});
const Settings = harnessesPlugin.thingValue(HarnessProvider, "provider-settings", {
	// Version 1 knew four harnesses by name and version 2 any; version 3 has a level for each, version 4 whether they lead.
	version: 4,
	migrate: (old, from) => {
		if (from === 3) {
			const kept = old as Static<typeof KeptV3>;
			return { ...kept, settings: { ...kept.settings, leads: FIRST_SETTINGS.leads } };
		}
		const { settings, isOffered } = old as Static<typeof KeptV2>;
		return { settings: settingsFromV2(settings), isOffered, since: 0, before: settings.unasked };
	},
	schema: Kept,
	empty: { settings: FIRST_SETTINGS, isOffered: false, since: 0, before: [] },
});

/** What the harnesses told of their own models, by harness. */
const Learned = harnessesPlugin.thingValue(HarnessProvider, "provider-known", {
	version: 3,
	migrate: (old, from) =>
		from === 1 ? fromV1(old as Static<typeof KeptV1>) : fromV2(old as Static<typeof KeptV2OfModels>),
	schema: obj({ known: map(Known) }),
	empty: { known: {} },
});

/** Warming would start turns of its own on the person's plan. */
const Cache = harnessesPlugin.thingValue(HarnessProvider, "provider-prompt-cache", {
	version: 1,
	schema: PromptCache,
	empty: { ...DEFAULT_PROMPT_CACHE, warm: false },
});

/** How often it is looked whether another provider has models by now. */
const LOOK_MS = 1_000;

export function serveEngine(
	host: FacetHost<PiRoamPrincipal>,
	facet: Parameters<Parameters<typeof defineFacet>[0]>[1],
): void {
	serveRequestTypes(facet, [HarnessQuestion, HarnessFields]);
	host.serve(Rows, ({ thing }, self) => {
		const kept = Settings.at(self, thing);
		const told = Learned.at(self, thing);
		return {
			rows: modelRows(
				self,
				self.derive([kept.value, told.value], ([{ settings, isOffered }, { known }]): ModelInfo[] =>
					// Cast: only the harnesses' ids are kept there.
					isOffered ? modelsOf(settings, known as KnownOf) : [],
				),
			),
			learn: async ({ harness, known, machine, isList, holds }, ctx) => {
				const before = told.value.value.known[harness] ?? UNKNOWN;
				// Most starts tell nothing new: then nothing is written, nor sent to any page.
				const how = { machine, isList, at: Date.now(), holds };
				if (JSON.stringify(learned(before, known, how)) === JSON.stringify(before)) return null;
				await told.update(
					(now) => ({
						known: { ...now.known, [harness]: learned(now.known[harness] ?? UNKNOWN, known, how) },
					}),
					ctx,
				);
				return null;
			},
			known: self.derive([told.value], ([{ known }]) => known),
			// Cast: only the harnesses' ids are kept there.
			effortsOf: async ({ model }) => {
				const efforts = effortsOf(model, told.value.value.known as KnownOf);
				return efforts === undefined ? null : [...efforts];
			},
			kept: kept.value,
			isOffered: self.derive([kept.value], ([{ isOffered }]) => isOffered),
			start: async (ctx) => {
				await kept.update((now) => (now.since === 0 ? { ...now, since: Date.now() } : now), ctx);
				return null;
			},
			offer: async (ctx) => {
				await kept.update((now) => ({ ...now, isOffered: true }), ctx);
				return null;
			},
		};
	});
	host.serve(
		HarnessModels,
		() => ({
			learn: async (args, ctx) => {
				const { thing } = await piOf(ctx);
				await (await ctx.get(Rows, { thing })).learn(args, ctx);
				return null;
			},
		}),
		{
			admit: (_params, principal) =>
				constant(principal.kind === "worker" ? allow({}) : deny("harnesses: for the sessions' workers")),
		},
	);
	thingServer(host, HarnessProvider, {
		policy: { restrict: {} },
		// What was built against version 1, such as a page still open over the update, knows its four alone.
		accepts: {
			1: {
				state: {
					settings: (now) => {
						const { unasked, atOnce } = settingsForV2(now);
						return { atOnce, unasked: CONVERSATION_IDS.filter((id) => unasked.includes(id)) };
					},
				},
				methods: {
					setAsks: { args: (args) => args, result: (result) => result },
					setAtOnce: { args: (args) => args, result: (result) => result },
				},
			},
			2: {
				state: { settings: settingsForV2 },
				methods: { setAtOnce: { args: (args) => args, result: (result) => result } },
			},
			3: { state: { settings: settingsForV3 } },
		},
		values: [Settings, Cache, Learned],
		implement: ({ thing, self }) => {
			const kept = Settings.at(self, thing);
			const cache = Cache.at(self, thing);
			const rows = self.get(Rows, { thing });
			const device = self.get(OneThing, { kind: ThisDevice.name });
			const change = (to: (now: EngineSettings) => EngineSettings, ctx: Parameters<typeof kept.update>[1]) =>
				kept.update((now) => ({ ...now, settings: to(now.settings) }), ctx);
			return {
				settings: () => self.derive([kept.value], ([{ settings }]) => settings),
				setAsks: ({ harness, asks }, ctx) => change((now) => withLevel(now, harness, asks ? "ask" : "own"), ctx),
				setLevel: ({ harness, level }, ctx) => change((now) => withLevel(now, harness, level), ctx),
				setLeads: ({ leads }, ctx) => change((now) => ({ ...now, leads }), ctx),
				setAtOnce: ({ atOnce }, ctx) => change((now) => ({ ...now, atOnce }), ctx),
				info: constant({
					providerType: ENGINE_TYPE,
					providerName: PROVIDER_NAME,
					method: "oauth" as const,
					status: "signedIn" as const,
					catalog: { kind: "listed" as const },
				}),
				models: self.list("models", rows.rows).value,
				// Each harness signs in by itself: nothing secret passes through Pi.
				authorize: async () => ({
					auth: { apiKey: "external-process" },
					env: {
						[SETTINGS_ENV]: JSON.stringify({
							...kept.value.value.settings,
							device: device.thing.value ?? "",
						} satisfies CarriedSettings),
					},
					source: "the harness's own sign-in",
				}),
				signInAgain: async () => {
					throw invalid("args", "harnesses: each harness signs in by its own command, in a terminal");
				},
				modelsRefreshedAt: self.derive([rows.known], ([known]): ModelsRefreshedAt => {
					const at = Math.max(0, ...Object.values(known).flatMap(({ machines }) => machines.map((one) => one.at)));
					return at === 0 ? { kind: "never" } : { kind: "refreshed", at: at as EpochMs };
				}),
				refreshModels: async (_args, ctx) => {
					const { pi } = await piOf(ctx);
					const { came } = await (await ctx.get(Lists, {})).askHere({ workspace: pi, again: true }, ctx);
					if (came.length === 0) throw invalid("args", "harnesses: none of them listed its models on this device");
					return null;
				},
				promptCache: cache.value,
				setPromptCache: (changed, ctx) => setPromptCache(cache, changed, ctx),
			};
		},
	});
	facet.contribute(ModelDefinitions, [
		{
			kind: HarnessProvider.name,
			definition: async (thing, model, ctx) => {
				const harness = harnessIn(model);
				if (harness === undefined) return undefined;
				// Cast: a thing of this kind.
				const rows = await ctx.get(Rows, { thing: thing as string as HarnessProviderId });
				return definitionOf(model, harness, (await rows.effortsOf({ model }, ctx)) ?? undefined);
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
			await offers.start(ctx);
			// Lists older than half a day are read anew once, when Pi starts: then agents and settings have them too.
			const list = async () => void (await (await ctx.get(Lists, {})).askHere({ workspace: pi, again: false }, ctx));
			if (offers.isOffered.value) return list();
			const models = await ctx.get(SessionModels, { workspace: pi, agents: "new" });
			for (;;) {
				const others = (await models.list!({}, ctx)).filter((row) => row.provider !== (thing as string));
				if (others.some((row) => row.models.length > 0)) {
					await offers.offer(ctx);
					return list();
				}
				await new Promise((resolve) => setTimeout(resolve, LOOK_MS).unref());
				ctx.abortSignal?.throwIfAborted();
			}
		});
	});
}
