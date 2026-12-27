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
	/**
	 * How it is told whether it can work on a machine: the program, another it needs, and a command that fails while
	 * nobody is signed in (none: it works without a sign-in too).
	 */
	readonly check: { readonly program: string; readonly needs?: string; readonly signedIn?: string };
	/** Whose plan or account its use counts against. */
	readonly billing: string;
	/** The model a new conversation starts with when its maker names none; the harness's own default when absent. */
	readonly model?: string;
	/** How it is started so that it asks before it acts: its mode, and variables of that one start. */
	readonly asking: { readonly mode: string; readonly env?: Readonly<Record<string, string>> };
	/**
	 * What it does without asking even so. No agent starts such a one: only people choose it, and its name says it.
	 * Antigravity asks before commands, and changed files in its folder at once (seen with 1.6.4).
	 */
	readonly unasked?: "files";
	/** By its own settings it asks nothing at all. */
	readonly asksNothing?: true;
};

/**
 * Rules for one start of OpenCode, over its own configuration, whose files stay as they are: it has no mode that asks,
 * and by itself runs commands and edits files at once, also in `plan`. Looking at files needs no question.
 */
const OPENCODE_RULES = [
	{ action: "*", resource: "*", effect: "ask" },
	...["read", "glob", "grep"].map((action) => ({ action, resource: "*", effect: "allow" })),
	{ action: "read", resource: "*.env", effect: "ask" },
	{ action: "read", resource: "*.env.*", effect: "ask" },
];
const OPENCODE_ASKS = {
	permissions: OPENCODE_RULES,
	// An agent's own rules come last there, so each built-in one gets these too.
	agents: Object.fromEntries(
		["build", "plan", "general", "explore"].map((agent) => [agent, { permissions: OPENCODE_RULES }]),
	),
};

export const HARNESSES: Readonly<Record<HarnessId, Harness>> = {
	"claude-code": {
		id: "claude-code",
		title: "Claude Code",
		// The ACP adapter of the Claude Agent SDK: it runs the Claude Code installed and signed in on this device.
		command: ["npx", "-y", "@agentclientprotocol/claude-agent-acp@0.119.2"],
		install: "Claude Code (https://docs.anthropic.com/en/docs/claude-code) and Node's npx",
		login: "claude auth login",
		check: { program: "claude", needs: "npx", signedIn: "claude auth status" },
		billing: "your Claude plan",
		asking: { mode: "default" },
	},
	codex: {
		id: "codex",
		title: "Codex",
		// The ACP adapter of the Codex app server; it uses the login of the Codex CLI (`~/.codex`).
		command: ["npx", "-y", "@agentclientprotocol/codex-acp@2.18.0"],
		install: "the Codex CLI (https://developers.openai.com/codex/cli) and Node's npx",
		login: "codex login",
		check: { program: "codex", needs: "npx", signedIn: "codex login status" },
		billing: "your ChatGPT plan or OpenAI key",
		asking: { mode: "read-only" },
	},
	opencode: {
		id: "opencode",
		title: "OpenCode",
		command: ["opencode", "acp"],
		install: "OpenCode (https://opencode.ai)",
		login: "opencode auth login",
		check: { program: "opencode" },
		billing: "the providers you signed in to in OpenCode",
		model: "opencode-go/deepseek-v4.1-flash",
		asking: { mode: "build", env: { OPENCODE_CONFIG_CONTENT: JSON.stringify(OPENCODE_ASKS) } },
		asksNothing: true,
	},
	antigravity: {
		id: "antigravity",
		title: "Antigravity",
		command: ["agy", "acp"],
		install: "the Antigravity CLI (https://antigravity.google/docs/getting-started)",
		login: "agy login",
		check: { program: "agy", signedIn: "agy models" },
		billing: "your Google plan",
		asking: { mode: "default" },
		unasked: "files",
	},
};

/** The variable that replaces a harness's command line: `PI_HARNESS_CLAUDE_CODE_COMMAND` and so on. */
export const commandVariable = (id: HarnessId): string => `PI_HARNESS_${id.toUpperCase().replaceAll("-", "_")}_COMMAND`;
