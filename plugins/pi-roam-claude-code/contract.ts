// The Claude Code model provider kind (`edgardo.claudecode.provider`): a model provider whose models are Claude's as
// the Claude Code CLI serves them. Only this plugin's server makes one (in Pi, at its start): Claude Code owns the login,
// so there is nothing to sign in with here. Data only: every facet imports it.
import { obj } from "@earendil-works/pi-roam/v1";
import { ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";
import { claudeCodePlugin } from "./plugin.ts";

/** The pi-ai provider id of its models: the kind's own. */
export const CLAUDE_CODE_PROVIDER = "claude-code" as ProviderTypeId;

/** The API id of its models: what its request code streams. */
export const CLAUDE_CODE_API = "claude-code-stream-json";

/**
 * The Claude Code model provider kind: `info` (from `claude auth status`), its `models` (the account's discovered
 * catalog, or the shipped fallback), when they were last refreshed, and its prompt cache settings.
 */
export const ClaudeCodeProvider = claudeCodePlugin.thing("provider", {
	implements: ModelProvider,
	version: 1,
	ticks: {},
	input: obj({}),
});
