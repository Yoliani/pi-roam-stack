// Whose a call to the server of `lead-http.ts` is. Over HTTP nobody says who calls: it may be the chat's own agent, one of
// the harness's own subagents, or whoever got hold of the token. But the harness tells over its ACP connection what its agents
// call, and marks what a subagent does (`own-reading.ts` takes those away). So a call counts only when the chat's own agent has
// one like it under way: to this server, this tool, with these arguments. The harness's program tells that, not its model.

import { asRecord, asText, type Json } from "../acp/acp.ts";
import { LEAD_NAME, type LeadCall } from "./lead.ts";

/** A call of the chat's own agent, as the harness told it so far. */
export type Reported = {
	readonly id: string;
	/** Its updates, joined. */
	readonly told: Json;
	/** How many calls it stood for: one is all, but for a script. */
	used: number;
};

/** The tool a harness that runs scripts calls them with. */
const SCRIPT = "execute";
/** How many calls one script may make: what it calls with isn't told, so they are only counted. */
export const SCRIPT_CALLS = 8;
/** From how many characters on a text that was cut short may stand for the whole. */
const CUT_MIN = 40;

const SERVER = ["server", "ServerName", "server_name", "serverName"];
const TOOL = ["tool", "ToolName", "tool_name", "toolName"];
const ARGS = ["arguments", "Arguments", "args", "input", "tool_input"];
const first = (from: Json, names: readonly string[]): unknown =>
	names.map((name) => from[name]).find((one) => one !== undefined);

/** A harness may give the server another name where it has one of that name: it puts something after it. */
const isServer = (name: string): boolean => new RegExp(`^${LEAD_NAME}([-_]\\w{1,20})?$`).test(name);
/** The tool in a name that has the server's before it: `pi_agents_delegate`, `mcp__pi_agents__delegate`. */
const joined = (name: string): string | undefined =>
	new RegExp(`^(?:mcp_{1,2})?${LEAD_NAME}_{1,2}([a-z]+)$`).exec(name)?.[1];

const json = (value: unknown): Json => {
	if (typeof value !== "string") return asRecord(value);
	try {
		return asRecord(JSON.parse(value));
	} catch {
		return {};
	}
};

/** Which of our tools `told` calls, and with what; `undefined`: none, or it doesn't say. */
function calledIn(told: Json): { readonly tool: string; readonly args: Json } | undefined {
	const raw = asRecord(told.rawInput);
	const server = first(raw, SERVER);
	const tool = first(raw, TOOL);
	if (typeof server === "string" && typeof tool === "string") {
		if (!isServer(server)) return undefined;
		const inner = first(raw, ARGS);
		// Some put the arguments beside the names.
		const rest: Json = Object.fromEntries(
			Object.entries(raw).filter(([name]) => !SERVER.includes(name) && !TOOL.includes(name)),
		);
		return { tool: joined(tool) ?? tool, args: inner === undefined ? rest : json(inner) };
	}
	const title = asText(told.title).trim();
	const name =
		joined(asText(told.name)) ??
		joined(asText(asRecord(told._meta)["cognition.ai/inferenceToolName"])) ??
		joined(/^(?:Run(?:ning)? )?(\S+?)\??$/.exec(title)?.[1] ?? "");
	return name === undefined ? undefined : { tool: name, args: raw };
}

/** Whether `reported` is a call of a tool of ours, whatever with. */
export const isOurs = (reported: Reported): boolean => calledIn(reported.told) !== undefined;

function isSame(given: unknown, told: unknown, isCut: boolean): boolean {
	if (JSON.stringify(given) === JSON.stringify(told)) return true;
	if (!isCut || typeof given !== "string" || typeof told !== "string") return false;
	const start = told.replace(/(…|\.\.\.)$/, "");
	return start.length >= CUT_MIN && given.startsWith(start);
}

/** Whether `reported` tells of `call`: this tool, with every argument as given and none besides. */
export function tellsOf(reported: Reported, { tool, args }: LeadCall, fields: readonly string[]): boolean {
	const called = calledIn(reported.told);
	if (called === undefined || called.tool !== tool) return false;
	const isCut = asRecord(reported.told._meta)["cognition.ai/toolInputTruncated"] === true;
	return fields.every((name) => isSame(args[name] ?? null, called.args[name] ?? null, isCut));
}

/** Whether `reported` is a script that names this tool of ours: what it calls it with isn't told. */
export function runs(reported: Reported, { tool }: LeadCall): boolean {
	if (asText(reported.told.name) !== SCRIPT) return false;
	const code = JSON.stringify(reported.told.rawInput ?? "");
	return code.includes(LEAD_NAME) && new RegExp(`\\b(?:${LEAD_NAME}_{1,2})?${tool}\\b`).test(code);
}

const NOTHING = "Nothing was done:";
/** What a refused call is told: what happened, what to do instead, and when to give up. */
export const REFUSED = {
	unseen:
		`${NOTHING} Pi didn't see the agent of this chat itself make this call. Only that one may use these tools, not a ` +
		"subagent of its own. If you are that one, call the tool directly, not from a script, once more. If that is refused " +
		"too, stop trying and tell the person that you can't start or reach other agents here.",
	many:
		`${NOTHING} one script makes at most ${SCRIPT_CALLS} calls of these tools, and this one made them. What those did ` +
		"stays. Call the tool directly for the rest.",
	shared:
		`${NOTHING} a subagent of your own is at work, so Pi can't tell which of you runs this script. Call the tool ` +
		"directly, not from a script. If you are that subagent, you can't use these tools: stop trying.",
} as const;
