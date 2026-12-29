// The server of `lead.ts` for a harness that takes no MCP server over its ACP connection: HTTP on 127.0.0.1, one for each
// process of a harness, gone with it. Its token is made anew for each and given over the harness's stdin alone: it is
// never in an argument, a variable, a file, a log or an error. It only lets one ask: what is done is decided by
// `lead-calls.ts`. Speaks MCP without sessions or streams: the revision 2026-07-28, and the ones before it that begin with
// `initialize`.

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { asRecord, asText, type Json } from "../acp/acp.ts";

const HOST = "127.0.0.1";
const PATH = "/mcp";
/** The longest request: a task is at most 100,000 characters. */
const BODY_MAX = 1_000_000;
/** How long a request may take to arrive whole. */
const ARRIVES_MS = 10_000;
/** The most connections at once. */
const CONNECTIONS_MAX = 32;
/** The revisions that begin with `initialize`, the newest first. */
const BEFORE = ["2025-11-25", "2025-06-18", "2025-03-26"];

export type LeadHttp = {
	/** As `session/new` declares it. */
	readonly declared: Json;
	/** The token in it, to be taken out of what the harness says. */
	readonly key: string;
	close(): void;
};
/** Answers one MCP request with its `result` or `error`; `signal` aborts when whoever asked went away. */
export type AnswerMcp = (
	request: { readonly method: string; readonly params: Json },
	signal: AbortSignal,
) => Promise<Json>;

const digest = (text: string) => createHash("sha256").update(text).digest();

/** Opens it; `name` is the server's for the harness. */
export async function openLeadHttp(name: string, answer: AnswerMcp): Promise<LeadHttp> {
	const token = randomBytes(32).toString("base64url");
	// Compared by digest: neither its length nor how much of it is right shows in the time it takes.
	const wanted = digest(`Bearer ${token}`);
	let host = "";
	const isWrong = ({ headers, method, url }: IncomingMessage): number | undefined => {
		// A page in a browser always says where it is from, and a name that was made to lead here isn't this address.
		if (headers.host !== host || headers.origin !== undefined || headers["sec-fetch-site"] !== undefined) return 403;
		if (!timingSafeEqual(digest(headers.authorization ?? ""), wanted)) return 401;
		if (url !== PATH) return 404;
		if (method !== "POST") return 405;
		return /^application\/json\b/i.test(headers["content-type"] ?? "") ? undefined : 415;
	};
	const server = createServer((request, response) => {
		const wrong = isWrong(request);
		if (wrong !== undefined) {
			response.writeHead(wrong, { connection: "close", ...(wrong === 405 && { allow: "POST" }) }).end();
			request.destroy();
			return;
		}
		serve(request, response, answer).catch(() => {
			// Never why: it might say what was sent.
			if (!response.headersSent) response.writeHead(500);
			response.end();
		});
	});
	server.requestTimeout = ARRIVES_MS;
	server.headersTimeout = ARRIVES_MS;
	server.maxConnections = CONNECTIONS_MAX;
	await new Promise<void>((resolve, reject) => {
		server.once("error", reject);
		server.listen({ host: HOST, port: 0, exclusive: true }, resolve);
	});
	// The harness's process keeps the worker, not this.
	server.unref();
	host = `${HOST}:${(server.address() as AddressInfo).port}`;
	return {
		key: token,
		declared: {
			type: "http",
			name,
			url: `http://${host}${PATH}`,
			headers: [{ name: "Authorization", value: `Bearer ${token}` }],
		},
		close: () => {
			server.close();
			server.closeAllConnections();
		},
	};
}

/** The body as text; `undefined`: too long. */
async function read(request: IncomingMessage): Promise<string | undefined> {
	const parts: Buffer[] = [];
	let size = 0;
	for await (const part of request as AsyncIterable<Buffer>) {
		size += part.length;
		if (size > BODY_MAX) return undefined;
		parts.push(part);
	}
	return Buffer.concat(parts).toString("utf8");
}

async function serve(request: IncomingMessage, response: ServerResponse, answer: AnswerMcp): Promise<void> {
	const gone = new AbortController();
	response.once("close", () => gone.abort());
	const say = (status: number, body: Json) =>
		void response
			.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" })
			.end(JSON.stringify({ jsonrpc: "2.0", ...body }));
	const body = await read(request);
	if (body === undefined) return void response.writeHead(413, { connection: "close" }).end();
	let message: unknown;
	try {
		message = JSON.parse(body);
	} catch {
		return say(400, { id: null, error: { code: -32700, message: "Parse error" } });
	}
	const { jsonrpc, id, method, params } = asRecord(message);
	if (jsonrpc !== "2.0" || typeof method !== "string")
		return say(400, { id: null, error: { code: -32600, message: "Expected one JSON-RPC request" } });
	// A notification: nothing here waits for any.
	if (id === undefined) return void response.writeHead(202).end();
	if (typeof id !== "string" && typeof id !== "number")
		return say(400, { id: null, error: { code: -32600, message: "Invalid request id" } });
	const given = asRecord(params);
	if (method === "ping") return say(200, { id, result: {} });
	if (method === "initialize") return say(200, { id, ...(await began(given, answer, gone.signal)) });
	say(200, { id, ...(await answer({ method, params: given }, gone.signal)) });
}

/** `initialize`, answered by what `server/discover` says. */
async function began({ protocolVersion }: Json, answer: AnswerMcp, signal: AbortSignal): Promise<Json> {
	const { capabilities, serverInfo, instructions } = asRecord(
		(await answer({ method: "server/discover", params: {} }, signal)).result,
	);
	const version = BEFORE.find((one) => one === asText(protocolVersion)) ?? BEFORE[0];
	return { result: { protocolVersion: version, capabilities, serverInfo, instructions } };
}
