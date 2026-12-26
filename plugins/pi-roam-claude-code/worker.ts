// The Claude Code model provider on a session's worker: its kind's request code (`ModelProviderCode`), loaded at the
// first request, streaming through the Claude Code CLI. The model's definitions come from the server; its `authorize`
// is the server's (a placeholder key: Claude Code owns the login).

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { createClaudeCodeProvider, endProvider } from "./claude-code/provider.ts";
import { ClaudeCodeProvider } from "./contract.ts";
import { claudeCodePlugin } from "./plugin.ts";

export default defineFacet((host, self) => {
	contribute(host, claudeCodePlugin.id("end-provider"), (object) => {
		object.open(async () => null, endProvider);
	});
	thingHarness(self, ClaudeCodeProvider);
	self.contribute(ModelProviderCode, [
		{ kind: ClaudeCodeProvider.name, load: async () => createClaudeCodeProvider() },
	]);
});
