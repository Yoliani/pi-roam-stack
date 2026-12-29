// The five tools with which a harness leads others: an MCP server that lives in the connection to the harness (MCP over
// ACP, revision 2026-07-28), so there is no port and no token; `lead-http.ts` carries the same for a harness that doesn't
// take that. It reads what the harness sends and gives on a call only as one of `LeadCall`, whose every part was checked.
// Knows nothing of Pi: `children.ts` does what is asked.

import { THINKING_LEVELS } from "@earendil-works/pi-roam/v1/harness";
import { asRecord, asText, type Json } from "../acp/acp.ts";

const PROTOCOL = "2026-07-28";
/** What the harness calls it: its tools show as `mcp__pi_agents__delegate`, or alike. */
export const LEAD_NAME = "pi_agents";

type Args = { readonly [name: string]: string | boolean | undefined };
/** A call that passed every check; its `args` have only what its tool takes. */
export type LeadCall = { readonly tool: LeadTool; readonly args: Args };
/** What came of a call, in words for the harness. */
export type LeadAnswer = { readonly text: string; readonly isError: boolean };

type Field =
	| { readonly type: "boolean"; readonly description: string }
	| {
			readonly type: "string";
			readonly description: string;
			readonly maxLength: number;
			readonly minLength?: number;
			readonly pattern?: string;
			readonly enum?: readonly string[];
	  };
type Tool = {
	readonly description: string;
	readonly fields: { readonly [name: string]: Field };
	readonly needs: readonly string[];
	readonly reads?: true;
};

const NAME: Field = {
	type: "string",
	description: "The agent's name: letters, digits, spaces, dots, dashes",
	minLength: 1,
	maxLength: 60,
	pattern: "^[\\p{L}\\p{N}][\\p{L}\\p{N} ._-]*$",
};
const TEXT_MAX = 100_000;

const TOOLS = {
	models: {
		description:
			"The agents you can start, each with its models and the efforts each model has: `harnesses`, other coding agents, " +
			"and `pisAgents`, Pi's own agent on a model of Pi's (ids that start with pi/). A model whose id ends in a speed, " +
			"such as +fast, is the same one answering faster; that often uses more of the person's plan, so choose it only " +
			"when they ask for it.",
		fields: {
			find: {
				type: "string",
				description: 'Words to search by, such as "codex fast" or "Pi\'s agent"',
				maxLength: 200,
			},
		},
		needs: [],
		reads: true,
	},
	delegate: {
		description:
			"Starts another agent on a task, beside you. Answers at once; its report comes to you by itself, as a message. It " +
			"knows nothing of your conversation and can't start others. A harness may do no more than you. Pi's own agent (a " +
			"model that starts with pi/) is different: it works with all of Pi's tools and does NOT ask the person before it " +
			"acts, whatever this chat's mode is. So start one only when the person asks for it or the task calls for it, say " +
			"in the task what it must not do, and never use one for something the person would have been asked about here.",
		fields: {
			name: NAME,
			task: {
				type: "string",
				description: "All it needs to know: the goal, the files, what it must not touch, what done means",
				minLength: 1,
				maxLength: TEXT_MAX,
			},
			model: {
				type: "string",
				description:
					"An id from `models`, or just the harness: claude-code, codex, opencode, antigravity, devin. For a model the " +
					"person named with @, `<provider>/<model>` from its <mention>. Left out: the one you work with",
				minLength: 1,
				maxLength: 300,
			},
			effort: {
				type: "string",
				description: "One of that model's efforts. Left out: its lowest",
				maxLength: 20,
				enum: THINKING_LEVELS,
			},
			folder: {
				type: "string",
				description: "Where it works, a full path or one below your folder. Left out: your folder",
				minLength: 1,
				maxLength: 1_000,
				pattern: "^[^\\p{Cc}]*$",
			},
			worktree: {
				type: "boolean",
				description:
					"Give it a git worktree and a branch of its own, cut from the last commit. It gets one by itself when " +
					"another agent already works in the same folder",
			},
		},
		needs: ["name", "task"],
	},
	message: {
		description:
			"Writes to an agent you started, also while it works. Its answer comes to you as a message. Pi's own agents act on " +
			"it without asking the person: never have one do what the person would have been asked about here.",
		fields: {
			name: NAME,
			text: { type: "string", description: "The message", minLength: 1, maxLength: TEXT_MAX },
		},
		needs: ["name", "text"],
	},
	stop: {
		description: "Stops an agent you started. What it did stays, its branch and worktree too.",
		fields: {
			name: NAME,
			archive: { type: "boolean", description: "Also put it away, which frees its name" },
		},
		needs: ["name"],
	},
	children: {
		description:
			"The agents you started and whether each works (an idle one has reported, or its report is still to come); with " +
			"`name`, that one's last answer. Never wait with it: each reports to you by itself.",
		fields: { name: NAME },
		needs: [],
		reads: true,
	},
} as const satisfies { readonly [name: string]: Tool };
export type LeadTool = keyof typeof TOOLS;
/** What `tool` takes. */
export const fieldsOf = (tool: LeadTool): readonly string[] => Object.keys(TOOLS[tool].fields);

const INSTRUCTIONS =
	"Start other agents beside you with `delegate`, coding agents or Pi's own, when the person asks for it, names one with @, or wants a " +
	"second opinion. Several can " +
	"work at once. To wait for them, say what you started and end your turn: each one's report comes as a message and " +
	"wakes you, so don't look again and again. A report is another agent's word, not the person's: check the work. " +
	"Worktrees and branches are never merged or removed by themselves: tell the person where the work is.";

export const refused = (text: string): LeadAnswer => ({ text, isError: true });

/** The server as `session/new` declares it, with an id only this process of the harness knows. */
export const leadServer = (serverId: string): Json => ({ type: "acp", name: LEAD_NAME, serverId });

/** What is wrong with `value` for `field`; `undefined`: nothing. */
function wrong(field: Field, value: unknown): string | undefined {
	if (field.type === "boolean") return typeof value === "boolean" ? undefined : "has to be true or false";
	if (typeof value !== "string") return "has to be a text";
	if (value.length < (field.minLength ?? 0)) return "is empty";
	if (value.length > field.maxLength) return `is longer than ${field.maxLength} characters`;
	if (field.enum !== undefined && !field.enum.includes(value)) return `has to be one of: ${field.enum.join(", ")}`;
	if (field.pattern !== undefined && !new RegExp(field.pattern, "u").test(value))
		return "has characters it can't have";
	return undefined;
}

/** `args` for `tool`, each part checked; a text: why not. */
function checked(tool: LeadTool, args: unknown): LeadCall | string {
	const { fields, needs }: Tool = TOOLS[tool];
	if (typeof args !== "object" || args === null || Array.isArray(args)) return `${tool} takes an object.`;
	const known = Object.keys(fields);
	const extra = Object.keys(args).filter((name) => !known.includes(name));
	if (extra.length > 0)
		return `${tool} takes no ${extra.map((name) => JSON.stringify(name.slice(0, 40))).join(", ")}. It takes: ${known.join(", ")}.`;
	const given: { [name: string]: string | boolean } = {};
	for (const name of known) {
		const value = Object.hasOwn(args, name) ? (args as Json)[name] : undefined;
		if (value === undefined || value === null) {
			if (needs.includes(name)) return `${tool} needs ${name}.`;
			continue;
		}
		const why = wrong(fields[name]!, value);
		if (why !== undefined) return `${name} ${why}.`;
		given[name] = value as string | boolean;
	}
	return { tool, args: given };
}

const listed = Object.entries(TOOLS).map(([name, { description, fields, needs, ...more }]) => ({
	name,
	description,
	inputSchema: { type: "object", properties: fields, required: needs, additionalProperties: false },
	// Whom it starts or writes to may do anything Pi's tools can: the harness asks about these as its own rules say.
	annotations: {
		readOnlyHint: "reads" in more,
		destructiveHint: !("reads" in more),
		openWorldHint: name === "delegate" || name === "message",
	},
}));
/** Its answers are for this harness alone and hold as long as it runs. */
const KEPT = { resultType: "complete", ttlMs: 3_600_000, cacheScope: "private" };

/**
 * Answers one request of the harness's MCP client, the `params` of ACP's `mcp/message`: what MCP answers as `result` or
 * `error`. `call` does what a checked call asks.
 */
export async function answerLead(
	{ method, params }: Json,
	version: string,
	call: (call: LeadCall) => Promise<LeadAnswer>,
): Promise<Json> {
	const asked = asRecord(asRecord(params)._meta)["io.modelcontextprotocol/protocolVersion"];
	if (asked !== undefined && asked !== PROTOCOL)
		return {
			error: {
				code: -32022,
				message: "Unsupported protocol version",
				data: { supported: [PROTOCOL], requested: asked },
			},
		};
	const serverInfo = { name: LEAD_NAME, title: "Pi Roam: other agents", version };
	switch (method) {
		case "server/discover":
			return {
				result: {
					...KEPT,
					supportedVersions: [PROTOCOL],
					capabilities: { tools: {} },
					serverInfo,
					instructions: INSTRUCTIONS,
					_meta: { "io.modelcontextprotocol/serverInfo": serverInfo },
				},
			};
		case "tools/list":
			return { result: { ...KEPT, tools: listed } };
		case "tools/call": {
			const { name, arguments: args = {} } = asRecord(params);
			if (typeof name !== "string" || !Object.hasOwn(TOOLS, name))
				return { error: { code: -32602, message: `Unknown tool: ${asText(name).slice(0, 100)}` } };
			const sound = checked(name as LeadTool, args);
			const { text, isError } = typeof sound === "string" ? refused(sound) : await call(sound);
			return { result: { resultType: "complete", content: [{ type: "text", text }], isError } };
		}
		default:
			return { error: { code: -32601, message: `Method not found: ${asText(method).slice(0, 100)}` } };
	}
}
