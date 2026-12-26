// The settings on the server, and which models can see. Pi's model lists don't say what a model takes, so each model's
// definition is read; only server code and a session's own worker may read one.

import { type Context, defineFacet, sessionOf, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CompatibleKind, type ProviderRows, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { givesTo, NEW_AGENTS, ServerRuntime, thingServer } from "@earendil-works/pi-roam/v1/server";
import { chooseLooker, takesPictures } from "./choose.ts";
import { DEFAULTS, VisionKind, VisionSettings } from "./contract.ts";
import { visionPlugin } from "./plugin.ts";

const Settings = visionPlugin.thingValue(VisionKind, "settings", {
	version: 1,
	schema: VisionSettings,
	empty: DEFAULTS,
});

export default defineFacet((host) => {
	thingServer(host, VisionKind, {
		values: [Settings],
		implement: ({ thing, workspace, caller, self }) => {
			const settings = Settings.at(self, thing);
			const runtime = self.registry(ServerRuntime);
			// A session's agents get their own models; a person sees those of a new session at the place.
			const own = caller.kind === "agent";
			const answers = givesTo(self, workspace, own ? { kind: "agent", session: sessionOf(workspace) } : NEW_AGENTS);
			const seeing = (context: Context) =>
				runtime.value.host.root((ctx) => seeingModels(workspace, own ? "own" : "new", ctx), context);
			const change = async (part: Partial<VisionSettings>, ctx: Parameters<typeof settings.update>[1]) => {
				let written = settings.value.value;
				await settings.update((now) => {
					written = { ...now, ...part };
					return written;
				}, ctx);
				return written;
			};
			const callable = (rows: readonly ProviderRows[]) =>
				// A compatible endpoint's requests need its configuration's revision, which Pi gives no plugin.
				rows.filter(({ provider }) => answers.value[provider]?.kind !== CompatibleKind.name);
			return {
				settings: () => settings.value,
				models: async (_args, ctx) => {
					const rows = callable(await seeing(ctx));
					return { rows, looker: chooseLooker(rows, settings.value.value.model) };
				},
				looker: async (_args, ctx) => chooseLooker(callable(await seeing(ctx)), settings.value.value.model),
				setOn: ({ on }, ctx) => change({ on }, ctx),
				setModel: ({ model }, ctx) => change({ model }, ctx),
			};
		},
		making: async ({ thing, input }, ctx) => {
			await Settings.start(thing, input, ctx);
		},
	});
});

type ServerCtx = Parameters<Parameters<ServerRuntime["host"]["root"]>[0]>[0];

/** The chat models that take pictures, of the providers `agents` in `workspace` may use, the nearest provider last. */
async function seeingModels(workspace: WorkspaceId, agents: "own" | "new", ctx: ServerCtx): Promise<ProviderRows[]> {
	const list = await ctx.get(SessionModels, { workspace, agents });
	await until(list.complete, (complete) => complete, ctx);
	const rows = await list.list!({}, ctx);
	const kept = await Promise.all(
		rows.map(async (row) => {
			const sees = await Promise.all(
				row.models.map(async ({ model }) => {
					try {
						return takesPictures(await list.definition!({ provider: row.provider, model }, ctx));
					} catch {
						ctx.abortSignal?.throwIfAborted();
						// Gone from its provider since the list was read.
						return false;
					}
				}),
			);
			const models = row.models.filter((_, at) => sees[at]);
			// The tool never asks for thinking, so the picker offers none.
			return {
				...row,
				models: models.map((info) => ({ ...info, reasoning: false, thinkingLevels: ["off" as const] })),
			};
		}),
	);
	return kept.filter(({ models }) => models.length > 0);
}
