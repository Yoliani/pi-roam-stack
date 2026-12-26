// The Claude Code provider on a session's worker: pi-ai's `Provider` for the kind's request code, streaming through the
// Claude Code CLI (`claude -p`). Its `auth` is a placeholder: Claude Code owns the credential, and Pi Roam's held
// provider asks the server's `authorize` for each request.

import {
	createProvider,
	loadProvider,
	type Provider,
	registerSessionResourceCleanup,
} from "@earendil-works/pi-roam/v1/worker";
import { endClaudeProcesses } from "./claude-cli.ts";
import { claudeCodeModels, PROVIDER_ID, setBuiltinAnthropicModels } from "./model-catalog.ts";
import { streamClaudeCode } from "./stream.ts";

// A session's resources end with it (its worker's stop): its warm Claude Code processes close too.
const stopCleanup = registerSessionResourceCleanup(endClaudeProcesses);

/** Ends every process with the plugin's code: a reload's new code starts its own. */
export function endProvider(): void {
	stopCleanup();
	endClaudeProcesses();
}

/** The provider the worker's `ModelProviderCode` loads at the kind's first request. */
export async function createClaudeCodeProvider(): Promise<Provider> {
	const anthropic = await loadProvider("anthropic");
	setBuiltinAnthropicModels(anthropic?.getModels() ?? []);
	return createProvider({
		id: PROVIDER_ID,
		name: "Claude Code",
		baseUrl: "process://claude-code",
		auth: {
			apiKey: {
				name: "Claude Code login",
				async resolve() {
					return { auth: { apiKey: "external-process" }, source: "Claude Code CLI" };
				},
			},
		},
		models: claudeCodeModels(),
		api: { stream: streamClaudeCode, streamSimple: streamClaudeCode },
	});
}
