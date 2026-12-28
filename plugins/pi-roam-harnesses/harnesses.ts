// The harnesses: coding agents that speak the Agent Client Protocol over stdio, each started as the unmodified program
// the person installed and signed in to. Adding one is adding an entry here. Data only: every facet imports it.

/** The harnesses' ids, in the order people see them. */
export const HARNESS_IDS = ["claude-code", "codex", "opencode", "antigravity", "devin"] as const;
export type HarnessId = (typeof HARNESS_IDS)[number];
/** The longest id, as stored. */
export const HARNESS_ID_MAX = 50;
/** Those of the older harness conversations beside a chat, whose stored rows name them: none is added there. */
export type ConversationHarness = (typeof CONVERSATION_IDS)[number];
export const CONVERSATION_IDS = [
	"claude-code",
	"codex",
	"opencode",
	"antigravity",
] as const satisfies readonly HarnessId[];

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
	/** The shell command that prints its models: it starts no session and sends no prompt. Read in `engine/lists.ts`. */
	readonly list: string;
	/** Effort and speed are part of a model's id. */
	readonly effortInId?: true;
	/** A desktop app of its maker may bring a program of the same name: one inside an app isn't taken. */
	readonly notInApp?: true;
	/** Whose plan or account its use counts against. */
	readonly billing: string;
	/** The model a new conversation starts with when its maker names none; the harness's own default when absent. */
	readonly model?: string;
	/**
	 * How it is started so that it asks before it acts: its mode, and variables of that one start; `stricter`: the modes
	 * that do less, which a person may put it in by its own commands.
	 */
	readonly asking: {
		readonly mode: string;
		readonly stricter?: readonly string[];
		readonly env?: Readonly<Record<string, string>>;
	};
	/** Answers it calls "once" that would do more, by their words: never offered. */
	readonly notOnce?: RegExp;
	/** Its own commands that aren't given from here: they sign in or out, act in its cloud, or lift its mode. */
	readonly refused?: { readonly account: readonly string[]; readonly mode: readonly string[] };
	/** Whether it asks questions with fields to fill in (ACP's elicitation). */
	readonly asksFields?: true;
	/**
	 * What it does without asking even so. No agent starts such a one: only people choose it, and its name says it.
	 * Antigravity asks before commands, and changed files in its folder at once (seen with 1.6.4). Devin has no other mode
	 * to work in over ACP (3000.18.13): its Code mode takes changes in the folder as allowed.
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

/**
 * What Claude Code answers when a program opens it, before any message: `initialize` alone, without settings, hooks, MCP
 * servers or a stored session.
 */
const CLAUDE_LIST = [
	`printf '%s\\n' '{"type":"control_request","request_id":"models","request":{"subtype":"initialize"}}' |`,
	"ENABLE_CLAUDEAI_MCP_SERVERS=false CLAUDE_CODE_AUTO_CONNECT_IDE=0",
	"claude -p --input-format stream-json --output-format stream-json --verbose --tools ''",
	`--setting-sources '' --strict-mcp-config --mcp-config '{"mcpServers":{}}' --disable-slash-commands`,
	"--permission-mode dontAsk --no-session-persistence",
].join(" ");
/**
 * OpenCode's service, where it runs already, lists efforts too, after a moment when it is new to the folder. Else its
 * plain list, by a server of that one command: by itself it would leave its service running.
 */
const OPENCODE_LIST = [
	'case "$(opencode service status 2>/dev/null)" in http*)',
	"for i in 1 2 3 4; do l=$(opencode api model.list 2>/dev/null) || break",
	`case "$l" in ''|*'"data":[]'*) sleep 1 ;; *) printf '%s' "$l"; exit 0 ;; esac; done ;; esac`,
	"opencode models --standalone",
].join("\n");

export const HARNESSES: Readonly<Record<HarnessId, Harness>> = {
	"claude-code": {
		id: "claude-code",
		title: "Claude Code",
		// The ACP adapter of the Claude Agent SDK: it runs the Claude Code installed and signed in on this device.
		command: ["npx", "-y", "@agentclientprotocol/claude-agent-acp@0.119.2"],
		install: "Claude Code (https://docs.anthropic.com/en/docs/claude-code) and Node's npx",
		login: "claude auth login",
		check: { program: "claude", needs: "npx", signedIn: "claude auth status" },
		list: CLAUDE_LIST,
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
		list: "codex debug models",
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
		list: OPENCODE_LIST,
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
		list: "agy models",
		effortInId: true,
		billing: "your Google plan",
		asking: { mode: "default" },
		unasked: "files",
	},
	devin: {
		id: "devin",
		title: "Devin",
		// Its agent inside this one program: by itself it may start a daemon that stays when this ends.
		command: ["devin", "acp", "--process-model", "in-process"],
		install: "the Devin CLI (`brew install --cask devin-cli`, or https://docs.devin.ai/cli)",
		login: "devin auth login",
		check: {
			program: "devin",
			// A key in its variable counts too. What the status says holds a name and ids: only read here, never printed.
			signedIn:
				'[ -n "$WINDSURF_API_KEY" ] || { s=$(devin auth status 2>&1) && ! printf %s "$s" | grep -qi "not logged in"; }',
		},
		notInApp: true,
		list: "devin models list --format json --process-model in-process",
		effortInId: true,
		billing: "your Devin plan",
		asking: { mode: "accept-edits", stricter: ["ask", "plan"] },
		notOnce: /bypass|switch to|accept edits|edit command|describe change|\b(session|project|always)\b/i,
		refused: {
			account: ["login", "logout", "share", "handoff", "cloud", "cloud-setup", "upload-secrets"],
			mode: ["bypass", "bypass-permissions", "yolo", "dangerous", "smart", "mode"],
		},
		asksFields: true,
		unasked: "files",
	},
};

/** The variable that replaces a harness's command line: `PI_HARNESS_CLAUDE_CODE_COMMAND` and so on. */
export const commandVariable = (id: HarnessId): string => `PI_HARNESS_${id.toUpperCase().replaceAll("-", "_")}_COMMAND`;
/** The variable with the shell command that lists its models then, printed as the harness itself does. */
export const listVariable = (id: HarnessId): string => commandVariable(id).replace(/COMMAND$/, "LIST_COMMAND");
