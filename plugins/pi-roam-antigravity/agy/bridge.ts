// Pi's tools for one Antigravity session, as an MCP server on this machine's loopback, behind a random token. A call
// stays open until Pi ran the tool and `settle` gives its result. The idea of holding the call open is
// pi-antigravity's (MIT, Rahul Arya, https://github.com/Rahularya01/pi-antigravity).

import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { uuidv7 } from "@earendil-works/pi-roam/v1";
import { asRecord, asText, type Json } from "./acp.ts";

/** The server's name in the session; Antigravity calls its tool `bash` `mcp_pi_bash`. */
export const SERVER = "pi";

export type BridgedTool = { readonly name: string; readonly description: string; readonly parameters: unknown };
export type BridgeCall = { readonly id: string; readonly name: string; readonly arguments: Json };
export type BridgeResult = {
	readonly content: ({ type: "text"; text: string } | { type: "image"; data: string; mimeType: string })[];
	readonly isError: boolean;
};

/** The tool Antigravity waits on with, for a call that outlasts `HOLD_MS`. */
export const WAIT_TOOL = "wait_for_pi_tool";
/** How long one answer is held back: Antigravity gives an MCP call up after three minutes, whatever it is told. */
const HOLD_MS = 150_000;

const BODY_MAX = 16 * 1024 * 1024;

export class ToolBridge {
	tools: readonly BridgedTool[] = [];
	readonly #token = randomBytes(32).toString("base64url");
	readonly #called: (call: BridgeCall) => void;
	readonly #holdMs: number;
	/** The calls Pi has no result for yet. */
	readonly #open = new Map<string, (result: BridgeResult) => void>();
	/** The results Antigravity hasn't fetched yet, those of open calls included. */
	readonly #results = new Map<string, Promise<BridgeResult>>();
	#server: Server | undefined;
	#closed = false;

	/** `called` hears each call; its result comes through `settle`. */
	constructor(called: (call: BridgeCall) => void, holdMs = HOLD_MS) {
		this.#called = called;
		this.#holdMs = holdMs;
	}

	/** The calls waiting for a result. */
	get waiting(): string[] {
		return [...this.#open.keys()];
	}

	/** Starts the server; answers it as ACP's `mcpServers` take one. */
	async start(): Promise<Json> {
		const server = createServer((request, response) => {
			this.#serve(request, response).catch(() => response.destroy());
		});
		// A tool may wait for a person for as long as they need.
		server.requestTimeout = 0;
		server.timeout = 0;
		await new Promise<void>((resolve, reject) => {
			server.once("error", reject);
			server.listen(0, "127.0.0.1", resolve);
		});
		// Closed while it started: nobody else would end it.
		if (this.#closed) {
			server.close();
			throw new Error("Pi stopped this turn.");
		}
		this.#server = server;
		const { port } = server.address() as AddressInfo;
		return {
			type: "http",
			name: SERVER,
			url: `http://127.0.0.1:${port}/mcp`,
			headers: [{ name: "Authorization", value: `Bearer ${this.#token}` }],
		};
	}

	/** Gives call `id` its result; nothing when it no longer waits. */
	settle(id: string, result: BridgeResult): void {
		this.#open.get(id)?.(result);
	}

	close(): void {
		this.#closed = true;
		for (const settle of [...this.#open.values()]) settle(failed("Pi stopped this turn."));
		this.#server?.close();
		this.#server?.closeAllConnections();
	}

	async #serve(request: IncomingMessage, response: ServerResponse): Promise<void> {
		if (!this.#authorized(request)) return end(response, 401);
		if (request.method !== "POST") return end(response, 405);
		let message: Json;
		try {
			message = asRecord(JSON.parse(await body(request)));
		} catch {
			return end(response, 400);
		}
		const { id, method } = message;
		if (id === undefined) return end(response, 202);
		const params = asRecord(message.params);
		const answer = (value: Json) => end(response, 200, { jsonrpc: "2.0", id, ...value });
		switch (method) {
			case "initialize":
				return answer({
					result: {
						protocolVersion: asText(params.protocolVersion) || "2025-03-26",
						capabilities: { tools: {} },
						serverInfo: { name: "pi-roam", version: "1" },
					},
				});
			case "ping":
				return answer({ result: {} });
			case "tools/list":
				return answer({
					result: {
						tools: [
							...this.tools.map(({ name, description, parameters }) => ({
								name,
								description,
								inputSchema: { type: "object", properties: {}, ...asRecord(parameters) },
							})),
							WAIT,
						],
					},
				});
			case "tools/call":
				return answer({ result: await this.#call(params, response) });
			default:
				return answer({ error: { code: -32601, message: `Unsupported: ${asText(method)}` } });
		}
	}

	#call(params: Json, response: ServerResponse): Promise<BridgeResult> | BridgeResult {
		const name = asText(params.name);
		const args = asRecord(params.arguments);
		if (name === WAIT_TOOL) return this.#held(asText(args.id), response);
		if (!this.tools.some((tool) => tool.name === name)) return failed(`Pi offers no tool ${name} now.`);
		const id = `agy_${uuidv7()}`;
		const result = new Promise<BridgeResult>((resolve) => {
			this.#open.set(id, (value) => {
				this.#open.delete(id);
				resolve(value);
			});
		});
		this.#results.set(id, result);
		this.#called({ id, name, arguments: args });
		return this.#held(id, response);
	}

	/** Call `id`'s result, or after `holdMs` that it still runs. */
	async #held(id: string, response: ServerResponse): Promise<BridgeResult> {
		const result = this.#results.get(id);
		if (result === undefined) return failed(`No call ${id} is running.`);
		let timer: NodeJS.Timeout | undefined;
		const late = new Promise<undefined>((resolve) => {
			timer = setTimeout(() => resolve(undefined), this.#holdMs);
			// Antigravity gave the wait up: the call runs on.
			response.once("close", () => resolve(undefined));
		});
		const value = await Promise.race([result, late]);
		clearTimeout(timer);
		if (value !== undefined) {
			this.#results.delete(id);
			return value;
		}
		const text = `Still running. Call ${WAIT_TOOL} with id "${id}" to wait for its result; don't start it again.`;
		return { content: [{ type: "text", text }], isError: false };
	}

	#authorized(request: IncomingMessage): boolean {
		const given = Buffer.from(request.headers.authorization ?? "");
		const wanted = Buffer.from(`Bearer ${this.#token}`);
		return given.length === wanted.length && timingSafeEqual(given, wanted);
	}
}

const WAIT = {
	name: WAIT_TOOL,
	description: "Waits for the result of a Pi tool call that was still running, by the id it answered with.",
	inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
};

export const failed = (text: string): BridgeResult => ({ content: [{ type: "text", text }], isError: true });

function end(response: ServerResponse, status: number, value?: Json): void {
	if (value === undefined) response.writeHead(status).end();
	else response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
}

async function body(request: IncomingMessage): Promise<string> {
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const chunk of request) {
		size += chunk.length;
		if (size > BODY_MAX) throw new Error("too large");
		chunks.push(chunk);
	}
	return Buffer.concat(chunks).toString("utf8");
}
