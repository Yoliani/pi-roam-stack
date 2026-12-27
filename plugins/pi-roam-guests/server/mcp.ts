// The door's language: the few parts of MCP a client needs to list tools and call one. One request, one answer, nothing
// kept in between. Adapted from Igor Warzocha's Agent Bridge (MIT, see LICENSE).

import type { Tool } from "./tools.ts";

const VERSIONS = ["2025-03-26", "2025-06-18", "2025-11-25"];
const NEWEST = "2026-07-28";
const serverInfo = { name: "Pi Roam", version: "1.0.0" };
const capabilities = { tools: {} };

export type Reply = { readonly text: string } | { readonly error: string };
export type Visit = {
	readonly tools: readonly Tool[];
	readonly run: (tool: Tool, args: Readonly<Record<string, unknown>>) => Promise<Reply>;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** Whether `args` are what `tool` takes: known names, texts within their length, numbers that are whole. */
function fits(tool: Tool, args: Record<string, unknown>): boolean {
	const { properties, required } = tool.inputSchema;
	return (
		required.every((name) => args[name] !== undefined) &&
		Object.entries(args).every(([name, value]) => {
			const rule = Object.hasOwn(properties, name) ? properties[name] : undefined;
			if (rule?.type === "string")
				return typeof value === "string" && value.trim() !== "" && value.length <= rule.maxLength;
			return rule?.type === "integer" && Number.isInteger(value) && Number(value) >= 1;
		})
	);
}

/** The answer to one JSON-RPC message; `undefined` for a notification, which gets none. */
export async function answer(body: unknown, { tools, run }: Visit): Promise<object | undefined> {
	const { jsonrpc, id, method, params } = isRecord(body) ? body : {};
	const known = typeof id === "string" || typeof id === "number";
	const send = (fields: object) => ({ jsonrpc: "2.0", id: known ? id : null, ...fields });
	const fail = (code: number, message: string) => send({ error: { code, message } });
	if (jsonrpc !== "2.0" || typeof method !== "string") return fail(-32600, "Invalid request");
	if (id === undefined) return undefined;
	if (!known) return fail(-32600, "Invalid request");
	const given = isRecord(params) ? params : {};
	const done = (result: object) => send({ result: { resultType: "complete", ...result } });
	switch (method) {
		case "initialize": {
			const asked = String(given.protocolVersion);
			const protocolVersion = VERSIONS.includes(asked) ? asked : VERSIONS.at(-1);
			return send({ result: { protocolVersion, serverInfo, capabilities } });
		}
		case "server/discover":
			return done({ serverInfo, supportedVersions: [NEWEST], capabilities });
		case "ping":
			return send({ result: {} });
		case "tools/list":
			return done({ ttlMs: 0, cacheScope: "private", tools });
		case "tools/call": {
			const tool = tools.find(({ name }) => name === given.name);
			if (tool === undefined) return fail(-32602, "Unknown tool");
			const args = given.arguments ?? {};
			if (!isRecord(args) || !fits(tool, args)) return fail(-32602, "Invalid arguments");
			const reply = await run(tool, args);
			const isError = "error" in reply;
			return done({ content: [{ type: "text", text: isError ? reply.error : reply.text }], isError });
		}
		default:
			return fail(-32601, "Unknown method");
	}
}
