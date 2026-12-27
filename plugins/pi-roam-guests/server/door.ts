// The one opening for guests: a small HTTP server on this machine only, 127.0.0.1. Whoever has no guest's key gets the
// same empty 401 whatever they ask, before anything of the request is read. With a key: one path, one method, a limited
// size and rate.

import { once } from "node:events";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { answer, type Visit } from "./mcp.ts";

export const BODY_MAX = 128 * 1024;
/** Requests of one guest in a minute. */
export const RATE = 60;
const CONNECTIONS = 64;

export type Door = {
	/** Whose key it is; the visit it may make. `undefined`: nobody's. */
	readonly enter: (key: string) => { readonly guest: string; readonly visit: Visit } | undefined;
	readonly failed: (error: unknown) => void;
};

/** Opens the door on `port`; answers how to close it. Throws when the port is taken. */
export async function openDoor(port: number, door: Door): Promise<() => Promise<void>> {
	const take = perMinute(RATE);
	const server = createServer(
		{ headersTimeout: 10_000, requestTimeout: 20_000, maxHeaderSize: 16 * 1024 },
		(request, response) => {
			void handle(request, response).catch((error: unknown) => {
				door.failed(error);
				if (response.headersSent) response.destroy();
				else end(response, 500);
			});
		},
	);
	server.maxConnections = CONNECTIONS;

	async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
		const key = /^Bearer +([!-~]{1,200})$/i.exec(request.headers.authorization ?? "")?.[1];
		const inside = key === undefined ? undefined : door.enter(key);
		if (inside === undefined) return end(response, 401);
		// A browser has no business here, whatever key its page got hold of.
		if (request.headers.origin !== undefined) return end(response, 403);
		if (!/\/mcp\/?$/.test((request.url ?? "").split("?")[0]!)) return end(response, 404);
		if (request.method !== "POST") return end(response, 405, { allow: "POST" });
		if (!take(inside.guest)) return end(response, 429, { "retry-after": "60" });
		const body = await bodyOf(request);
		if (body === undefined) return end(response, 413);
		let message: unknown;
		try {
			message = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
		} catch {
			return end(response, 400);
		}
		const reply = await answer(message, inside.visit);
		if (reply === undefined) return void response.writeHead(202, { "content-length": "0" }).end();
		const text = JSON.stringify(reply);
		response
			.writeHead(200, {
				"content-type": "application/json",
				"content-length": Buffer.byteLength(text),
				"cache-control": "no-store",
			})
			.end(text);
	}

	server.listen(port, "127.0.0.1");
	await once(server, "listening");
	server.on("error", door.failed);
	return async () => {
		server.close();
		server.closeAllConnections();
		if (server.listening) await once(server, "close");
	};
}

/** An empty answer. The connection goes with it: what else was sent is never read. */
function end(response: ServerResponse, status: number, headers: Record<string, string> = {}): void {
	response.writeHead(status, { ...headers, "content-length": "0", connection: "close" }).end();
}

/** The whole body, however it is sent; `undefined` once it is too long. */
async function bodyOf(request: IncomingMessage): Promise<Buffer | undefined> {
	if (Number(request.headers["content-length"] ?? 0) > BODY_MAX) return undefined;
	const chunks: Buffer[] = [];
	let size = 0;
	for await (const chunk of request as AsyncIterable<Buffer>) {
		size += chunk.byteLength;
		if (size > BODY_MAX) return undefined;
		chunks.push(chunk);
	}
	return Buffer.concat(chunks);
}

/** Counts in memory: a restart starts a minute over. */
function perMinute(most: number): (name: string) => boolean {
	let minute = 0;
	let counts = new Map<string, number>();
	return (name) => {
		const now = Math.floor(Date.now() / 60_000);
		if (now !== minute) {
			minute = now;
			counts = new Map();
		}
		const count = counts.get(name) ?? 0;
		counts.set(name, count + 1);
		return count < most;
	};
}
