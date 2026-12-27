// Requests to Google's MCP servers. They are stateless (MCP 2026-07-28): every request says what Pi can do.

import type { Answers, ServiceRound, ServiceTool } from "../contract.ts";
import { isRecord } from "../json.ts";
import { type BuiltInId, kindOf, SERVICES } from "../services.ts";

const PROTOCOL = "2026-07-28";
const REQUEST_MS = 120_000;
const MAX_PAGES = 20;
const META = {
	"io.modelcontextprotocol/protocolVersion": PROTOCOL,
	// Google names the app by this in its question.
	"io.modelcontextprotocol/clientInfo": { name: "Pi", version: "0.1.0" },
	// Without this Google holds results back instead of asking.
	"io.modelcontextprotocol/clientCapabilities": { elicitation: { form: {} } },
};

/** Google refused the access token. */
export class Unauthorized extends Error {}
export class GoogleError extends Error {
	readonly code: number | undefined;
	/** Whether it says that nothing was done. */
	readonly sure: boolean;
	constructor(message: string, code?: number, sure = false) {
		super(message);
		this.code = code;
		this.sure = sure;
	}
}

/** It broke off while a mail was going out: nobody knows whether it did. */
export class Unclear extends Error {}
/** Answers that say for certain that nothing was done. */
const SURE = new Set([-32700, -32600, -32601, -32602]);
const refused = (status: number) => status >= 400 && status < 500 && status !== 408;

let nextId = 1;

/** The answer to request `id`, from plain JSON or from a stream of events. */
function answerIn(body: string, type: string, id: number): Record<string, unknown> | undefined {
	const texts = type.includes("text/event-stream")
		? body.split(/\r?\n\r?\n/).map((event) =>
				event
					.split(/\r?\n/)
					.filter((line) => line.startsWith("data:"))
					.map((line) => line.slice(5).trimStart())
					.join("\n"),
			)
		: [body];
	for (const text of texts) {
		if (!text) continue;
		try {
			const message: unknown = JSON.parse(text);
			if (isRecord(message) && message.id === id) return message;
		} catch {
			// Not an answer.
		}
	}
	return undefined;
}

async function request(
	service: BuiltInId,
	token: string,
	method: string,
	params: Record<string, unknown>,
	signal?: AbortSignal,
): Promise<Record<string, unknown>> {
	const id = nextId++;
	const limit = AbortSignal.timeout(REQUEST_MS);
	const response = await fetch(SERVICES[service].url, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${token}`,
			"Content-Type": "application/json",
			Accept: "application/json, text/event-stream",
			"MCP-Protocol-Version": PROTOCOL,
			"Mcp-Method": method,
			...(typeof params.name === "string" ? { "Mcp-Name": params.name } : {}),
		},
		body: JSON.stringify({ jsonrpc: "2.0", id, method, params: { ...params, _meta: META } }),
		// The token goes to the service's address and nowhere else.
		redirect: "error",
		signal: signal ? AbortSignal.any([signal, limit]) : limit,
	});
	const body = await response.text();
	if (response.status === 401) throw new Unauthorized();
	const answer = answerIn(body, response.headers.get("content-type") ?? "", id);
	if (answer && isRecord(answer.error))
		throw new GoogleError(
			typeof answer.error.message === "string" ? answer.error.message : "Google answered with an error",
			typeof answer.error.code === "number" ? answer.error.code : undefined,
			refused(response.status) || SURE.has(Number(answer.error.code)),
		);
	if (!answer || !isRecord(answer.result))
		throw new GoogleError(`Google answered with status ${response.status}`, undefined, refused(response.status));
	return answer.result;
}

export async function listTools(service: BuiltInId, token: string, signal?: AbortSignal): Promise<ServiceTool[]> {
	const tools: ServiceTool[] = [];
	let cursor: string | undefined;
	for (let page = 0; page < MAX_PAGES; page++) {
		const result = await request(service, token, "tools/list", cursor ? { cursor } : {}, signal);
		for (const tool of Array.isArray(result.tools) ? result.tools : [])
			if (
				isRecord(tool) &&
				typeof tool.name === "string" &&
				kindOf(service, tool.name) &&
				isRecord(tool.inputSchema)
			)
				tools.push({
					name: tool.name,
					description: typeof tool.description === "string" ? tool.description : "",
					// It came as JSON.
					inputSchema: tool.inputSchema as ServiceTool["inputSchema"],
					reads: kindOf(service, tool.name) === "read",
					mark: "",
				});
		if (typeof result.nextCursor !== "string" || result.nextCursor === "") return tools;
		cursor = result.nextCursor;
	}
	return tools;
}

export async function callTool(
	service: BuiltInId,
	token: string,
	name: string,
	args: Record<string, unknown>,
	answers: Answers | undefined,
	signal?: AbortSignal,
): Promise<ServiceRound> {
	const result = await request(service, token, "tools/call", { name, arguments: args, ...answers }, signal).catch(
		(error: unknown) => {
			const sure = error instanceof Unauthorized || (error instanceof GoogleError && error.sure);
			throw kindOf(service, name) === "send" && !sure ? new Unclear() : error;
		},
	);
	const { inputRequests, requestState, resultType, ...rest } = result;
	if (resultType === undefined || resultType === "complete") return { kind: "complete", result: rest };
	if (resultType !== "input_required" || !isRecord(inputRequests))
		throw new GoogleError("Google answered in a way Pi doesn't know");
	return {
		kind: "input",
		requests: Object.fromEntries(
			Object.entries(inputRequests).map(([key, asked]) => [
				key,
				{ method: isRecord(asked) ? String(asked.method) : "", params: (isRecord(asked) && asked.params) || {} },
			]),
		),
		...(typeof requestState === "string" ? { requestState } : {}),
	};
}
