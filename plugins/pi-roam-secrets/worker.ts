// The secrets on a session's worker: the agents' tools through the nearest set of switches, each while its switch is on.

import { contribute, defineFacet, withTicks } from "@earendil-works/pi-roam/v1";
import { CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	inEffectAt,
	type OpenHarness,
	SessionHarness,
	switchedTools,
	switchesTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { SecretsToolsKind, SWITCHES } from "./contract.ts";
import { secretsPlugin } from "./plugin.ts";
import { DESCRIPTION, INSTRUCTIONS, secretsTools } from "./tools.ts";

export default defineFacet((host, self) => {
	// The open harness knows where a conversation works. A registry is read from an object's `self`, so an object of the
	// facet's own life reads it for the tools.
	let harness: { readonly value: OpenHarness | undefined } | undefined;
	contribute(host, secretsPlugin.id("where"), (part) => {
		harness = part.registry(SessionHarness);
	});
	switchedTools(
		self,
		SecretsToolsKind,
		secretsTools(
			async (conversation, context) => harness?.value?.location(conversation, context),
			async (context) => {
				const here = harness?.value?.objects?.here;
				if (here === undefined) return false;
				return chord(async (ctx) => {
					const tools = await inEffectAt(here, undefined, CodingToolsKind, ctx);
					const use = tools === undefined ? undefined : withTicks(tools, "use");
					return use !== undefined && !use.disabled.value.includes("bash");
				}, context);
			},
		),
	);
	switchesTools(self, SecretsToolsKind, {
		description: DESCRIPTION,
		instructions: INSTRUCTIONS,
		names: SWITCHES,
		seed: "Secrets",
	});
});
