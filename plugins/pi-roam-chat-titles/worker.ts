// The plugin on a session's worker: hooks the first run of the main conversation while Chat titles are on here, goes on
// with a title a stopped worker left pending, and serves "Write a new title".

import {
	allow,
	BACKGROUND_CONTEXT,
	constant,
	contribute,
	defineFacet,
	deny,
	type KindName,
	type PiRoamPrincipal,
	reportError,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { GenerationTask, hook, WorkerBusy, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import {
	againWhen,
	type InterfaceHeld,
	type OpenHarness,
	SessionHarness,
	SessionSettings,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { type TitleSettings, Titles, TitlesKind } from "./contract.ts";
import { titlesPlugin } from "./plugin.ts";
import { TitleWriter } from "./writer.ts";

export default defineFacet((host) => {
	let titles: TitleWriter | undefined;

	// Registries are read from an object's `self`.
	contribute(host, titlesPlugin.id("harness"), (part) => {
		const code = part.registry(ModelProviderCode);
		const runtime = part.registry(WorkerRuntime);
		const harnesses = part.registry(SessionHarness);
		const settings = part.registry(SessionSettings);
		const busy = part.writable(0);
		part.contribute(WorkerBusy, busy);

		let providers: readonly InterfaceHeld<typeof ModelProvider>[] = [];
		thingHarness(part, ModelProvider, (things) => {
			providers = things;
			return {};
		});

		/** The settings that apply, and where this session is. */
		let applied: (() => TitleSettings) | undefined;
		let workspace: WorkspaceId;
		const main = () => (settings.value?.known === true ? settings.value.main : undefined);
		const writer = new TitleWriter(
			{
				harness: async () =>
					(await until(
						harnesses,
						(open) => open !== undefined && !open.closing,
						BACKGROUND_CONTEXT,
					)) as OpenHarness,
				settings: () => applied?.(),
				host: runtime.value.host,
				sources: () => ({
					host: runtime.value.host,
					workspace,
					providers,
					code: (kind: KindName) => code.value.get(kind)?.value,
				}),
				main,
				session: runtime.value.session,
			},
			(delta) => busy.set(busy.value + delta),
		);
		titles = writer;

		let resumed = false;
		/** A title that a worker stopped in the middle of, once in this worker's life. */
		const resume = () => {
			if (resumed) return;
			resumed = true;
			void (async () => {
				const harness = (await until(
					harnesses,
					(open) => open !== undefined && !open.closing,
					BACKGROUND_CONTEXT,
				)) as OpenHarness;
				await harness.ready(BACKGROUND_CONTEXT);
				const conversation = main();
				if (conversation !== undefined) writer.first(conversation, false);
			})().catch((error: unknown) => reportError("chat titles: no resume", error, BACKGROUND_CONTEXT));
		};

		const titling = hook(GenerationTask, {
			beforeRequest: async (_request, api, context) => {
				writer.know(api.models);
				const conversation = conversationKey(api.conversationId);
				if (conversation !== main()) return undefined;
				// The first run only: an answer already there means an older chat, which nothing renames by itself.
				const { items } = await api.entries({ order: "ascending" }, 20, undefined, context);
				if (items.some((entry) => entry.model?.[0]?.role === "assistant")) resume();
				else writer.first(conversation, true);
				return undefined;
			},
		});

		thingHarness(part, TitlesKind, (things, { here }) => {
			// The nearest applies alone.
			const use = withTicks(things.at(-1)?.ref, "use");
			applied = use === undefined ? undefined : () => use.settings.value;
			workspace = here.info.value.workspace;
			if (use === undefined) return {};
			const again = againWhen([use.settings], ({ on }) => on);
			if (!use.settings.value.on) return { again };
			resume();
			return { hooks: [titling], again };
		});
	});

	host.serve(Titles, () => ({ write: async (_args, ctx) => titles?.write(ctx) ?? { none: "off" as const } }), {
		admit: (_params, principal: PiRoamPrincipal) =>
			constant(principal.kind === "server" ? allow({}) : deny("chat titles: for Pi's server only")),
	});
});
