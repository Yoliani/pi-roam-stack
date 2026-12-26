// The plugin on a session's worker: the tool, given while Vision is on at the session and one of its conversations runs
// on a model that can't see pictures. Pi gives a session's conversations the same tools, so in a session that mixes
// models the ones that see get it too.

import { contribute, defineFacet, forbidden, withTicks } from "@earendil-works/pi-roam/v1";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import {
	againAll,
	againWhen,
	type InterfaceHeld,
	SessionSettings,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { Blindness } from "./blindness.ts";
import { type VisionId, VisionKind } from "./contract.ts";
import { lookTool } from "./look.ts";
import { visionPlugin } from "./plugin.ts";

export default defineFacet((host) => {
	// Registries are read from an object's `self`.
	contribute(host, visionPlugin.id("agent"), (self) => {
		const code = self.registry(ModelProviderCode);
		const { images, host: worker } = self.registry(WorkerRuntime).value;
		const blindness = new Blindness(self.registry(SessionSettings), worker);
		let providers: readonly InterfaceHeld<typeof ModelProvider>[] = [];
		thingHarness(self, ModelProvider, (things) => {
			providers = things;
			return {};
		});
		let nearest: VisionId | undefined;
		thingHarness(self, VisionKind, (things, { here }) => {
			const held = things.at(-1);
			nearest = held?.thing;
			const use = held === undefined ? undefined : withTicks(held.ref, "use");
			if (held === undefined || use === undefined) return {};
			const follow = againWhen([use.settings], ({ on }) => on);
			if (!use.settings.value.on) return { again: follow };
			const { workspace } = here.info.value;
			const tool = lookTool({
				images,
				workspace,
				looker: async (context) => {
					// The settings may have changed since the model was offered the tool.
					const now = held.thing === nearest ? withTicks(held.ref, "use") : undefined;
					if (now === undefined || !now.settings.value.on) throw forbidden("Vision is switched off here.");
					return { looker: await now.looker({}, context), chosen: now.settings.value.model !== null };
				},
				provider: (thing) => providers.find((each) => each.thing === thing),
				code: (kind) => code.value.get(kind)?.value,
			});
			return {
				tools: blindness.any() ? [tool] : [],
				again: againAll(follow, (refresh) => blindness.follow(refresh, workspace)),
				ready: (context) => blindness.learn(workspace, context),
			};
		});
	});
});
