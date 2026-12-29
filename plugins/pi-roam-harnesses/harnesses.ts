// The harnesses: coding agents that speak the Agent Client Protocol over stdio, each started as the unmodified program
// the person installed and signed in to. Adding one is adding an entry here. Data only: every facet imports it.

import type { Level } from "./levels.ts";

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

/** How a harness is started for one level. */
export type Start = {
	/** Its mode; none: the one it starts in. */
	readonly mode?: string;
	/** Variables of that one start. */
	readonly env?: Readonly<Record<string, string>>;
	/** More words of its command line. */
	readonly args?: readonly string[];
	/**
	 * What it does without asking even so. Antigravity's `default` changed files in its folder at once (seen with 1.6.4),
	 * and Devin's Code mode takes such changes as allowed (3000.18.13). So no agent starts it where it is to ask first.
	 */
	readonly unasked?: "files";
};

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
	/** What it offers of `LEVELS`, by its own modes: none is made up by answering its questions. */
	readonly starts: Readonly<Partial<Record<Level, Start>> & { ask: Start; bypass: Start }>;
	/** Its modes that do less than any of these, which a person may put it in by its own commands. */
	readonly stricter?: readonly string[];
	/** Answers it calls "once" that would do more, by their words: never offered. */
	readonly notOnce?: RegExp;
	/** Its own commands that aren't given from here: they sign in or out, act in its cloud, or lift its mode. */
	readonly refused?: { readonly account: readonly string[]; readonly mode: readonly string[] };
	/** Whether it asks questions with fields to fill in (ACP's elicitation). */
	readonly asksFields?: true;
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
		// The adapter's modes (`session-mode.js`). As root, or where its settings forbid it, it offers no bypass.
		starts: {
			plan: { mode: "plan" },
			ask: { mode: "default" },
			edits: { mode: "acceptEdits" },
			auto: { mode: "auto" },
			bypass: { mode: "bypassPermissions" },
		},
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
		// The adapter's modes (`AgentMode`): the last has no sandbox and never asks.
		starts: {
			ask: { mode: "read-only" },
			edits: { mode: "workspace-write" },
			auto: { mode: "agent" },
			bypass: { mode: "agent-full-access" },
		},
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
		// Its modes are agents, not permissions. By itself it asks nothing; rules in its own configuration still count.
		starts: {
			ask: { mode: "build", env: { OPENCODE_CONFIG_CONTENT: JSON.stringify(OPENCODE_ASKS) } },
			bypass: {},
		},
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
		// Its ACP modes, and a flag of `agy acp` ("Auto-approve all tool permission requests"): it has no mode for that.
		starts: {
			plan: { mode: "plan" },
			ask: { mode: "default", unasked: "files" },
			edits: { mode: "accept-edits" },
			auto: { mode: "auto" },
			bypass: { mode: "default", args: ["--dangerously-skip-permissions"] },
		},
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
		// The modes it told over ACP: Plan, Code, Smart and Bypass Permissions.
		starts: {
			plan: { mode: "plan" },
			ask: { mode: "accept-edits", unasked: "files" },
			auto: { mode: "smart" },
			bypass: { mode: "bypass" },
		},
		stricter: ["ask", "plan"],
		notOnce: /bypass|switch to|accept edits|edit command|describe change|\b(session|project|always)\b/i,
		refused: {
			account: ["login", "logout", "share", "handoff", "cloud", "cloud-setup", "upload-secrets"],
			mode: ["bypass", "bypass-permissions", "yolo", "dangerous", "smart", "mode"],
		},
		asksFields: true,
	},
};

/** The variable that replaces a harness's command line: `PI_HARNESS_CLAUDE_CODE_COMMAND` and so on. */
export const commandVariable = (id: HarnessId): string => `PI_HARNESS_${id.toUpperCase().replaceAll("-", "_")}_COMMAND`;
/** The variable with the shell command that lists its models then, printed as the harness itself does. */
export const listVariable = (id: HarnessId): string => commandVariable(id).replace(/COMMAND$/, "LIST_COMMAND");

/** The level of `harness` that `mode` is; `undefined`: none, or one that more than the mode makes. */
export const levelOfMode = (harness: HarnessId, mode: string): Level | undefined =>
	(Object.entries(HARNESSES[harness].starts) as [Level, Start][]).find(
		([, start]) => start.mode === mode && start.args === undefined,
	)?.[0];

/** `level` as `harness` has it: asking first where it lacks one between that and bypass. It may lack a plan too. */
export const offeredLevel = (harness: HarnessId, level: Level): Level =>
	level === "own" || level === "plan" || HARNESSES[harness].starts[level] !== undefined ? level : "ask";
