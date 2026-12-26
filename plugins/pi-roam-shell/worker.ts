// The plugin on a session's worker: the agents' tools, and Pi's own `bash` with a way to the background.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness, switchedTools, switchesTools } from "@earendil-works/pi-roam/v1/worker/harness";
import { serveBash } from "./bash.ts";
import { ShellTools, SWITCHES } from "./contract.ts";
import { shellPlugin } from "./plugin.ts";
import { DESCRIPTION, INSTRUCTIONS, shellTools } from "./tools.ts";

export default defineFacet((host, self) => {
	serveBash(host);
	switchesTools(self, ShellTools, {
		description: DESCRIPTION,
		instructions: INSTRUCTIONS,
		names: SWITCHES,
		seed: "Shell",
	});
	// A registry is read from an object's `self`.
	contribute(host, shellPlugin.id("agent"), (own) => {
		const { session, host: root } = own.registry(WorkerRuntime).value;
		const harness = own.registry(SessionHarness);
		const tools = shellTools(session, root, async (conversation, context) =>
			harness.value?.location(conversationKey(conversation), context),
		);
		switchedTools(own, ShellTools, tools);
	});
});
