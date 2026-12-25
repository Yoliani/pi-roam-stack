// The harnesses: coding agents that speak the Agent Client Protocol over stdio, each started as the unmodified program
// the person installed and signed in to. Adding one is adding an entry here. Data only: every facet imports it.

/** The harnesses' ids, in the order people see them. */
export const HARNESS_IDS = ["claude-code", "codex", "opencode", "antigravity"] as const;
export type HarnessId = (typeof HARNESS_IDS)[number];

export type Harness = {
	readonly id: HarnessId;
	/** Its name for people. */
	readonly title: string;
	/** The command line that starts it as an ACP agent; `PI_HARNESS_<ID>_COMMAND` replaces it. */
	readonly command: readonly string[];
	/** What to install when the command isn't there. */
	readonly install: string;
	/** What to run when it says it isn't signed in. */
	readonly login: string;
	/** Whose plan or account its use counts against. */
	readonly billing: string;
	/** The model a new conversation starts with when its maker names none; the harness's own default when absent. */
	readonly model?: string;
};

export const HARNESSES: Readonly<Record<HarnessId, Harness>> = {
	"claude-code": {
		id: "claude-code",
		title: "Claude Code",
		// The ACP adapter of the Claude Agent SDK: it runs the Claude Code installed and signed in on this device.
		command: ["npx", "-y", "@agentclientprotocol/claude-agent-acp@0.119.2"],
		install: "Claude Code (https://docs.anthropic.com/en/docs/claude-code) and Node's npx",
		login: "claude auth login",
		billing: "your Claude plan",
	},
	codex: {
		id: "codex",
		title: "Codex",
		// The ACP adapter of the Codex app server; it uses the login of the Codex CLI (`~/.codex`).
		command: ["npx", "-y", "@agentclientprotocol/codex-acp@2.18.0"],
		install: "the Codex CLI (https://developers.openai.com/codex/cli) and Node's npx",
		login: "codex login",
		billing: "your ChatGPT plan or OpenAI key",
	},
	opencode: {
		id: "opencode",
		title: "OpenCode",
		command: ["opencode", "acp"],
		install: "OpenCode (https://opencode.ai)",
		login: "opencode auth login",
		billing: "the providers you signed in to in OpenCode",
		model: "opencode-go/deepseek-v4.1-flash",
	},
	antigravity: {
		id: "antigravity",
		title: "Antigravity",
		command: ["agy", "acp"],
		install: "the Antigravity CLI (https://antigravity.google/docs/getting-started)",
		login: "agy login",
		billing: "your Google plan",
	},
};

/** The variable that replaces a harness's command line: `PI_HARNESS_CLAUDE_CODE_COMMAND` and so on. */
export const commandVariable = (id: HarnessId): string => `PI_HARNESS_${id.toUpperCase().replaceAll("-", "_")}_COMMAND`;
