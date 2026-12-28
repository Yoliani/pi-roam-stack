// A web of the test's own behind `https.request`: a directory and MCP servers, each by its host name. Any other host
// fails, so no test reaches the network.
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import https from "node:https";
import type { AddressInfo } from "node:net";

type Json = Record<string, unknown>;
export interface Hit {
	readonly host: string;
	readonly path: string;
	readonly query: readonly (readonly [string, string])[];
	readonly method: string;
	readonly headers: http.IncomingHttpHeaders;
	readonly body: string;
}
export const tool = (name: string, more: Json = {}) => ({
	name,
	description: `Does ${name}`,
	inputSchema: { type: "object", properties: {} },
	...more,
});
const READS = { annotations: { readOnlyHint: true } };
const QUESTION = {
	message: "Really change it?",
	requestedSchema: { type: "object", properties: { sure: { type: "boolean", title: "Sure" } } },
};

/** What one entry of the directory looks like. */
export const entry = (domain: string, surfaces: Json[], more: Json = {}) => ({
	domain,
	name: domain,
	description: `About ${domain}`,
	kinds: surfaces.map(({ kind }) => kind),
	url: `https://integrations.sh/${domain}/`,
	surfaces,
	...more,
});

export class FakeWeb {
	readonly hits: Hit[] = [];
	/** What tools were called with, and what the person answered the service. */
	readonly calls: Json[] = [];
	readonly answers: unknown[] = [];
	/** What a tool gives back as JSON in a text, as most services do. */
	results: Json = {};
	tools: Json[] = [tool("find", READS), tool("change")];
	/** What the directory finds, or an answer it shouldn't give. */
	found: unknown = { results: [] };
	directoryDown = false;
	/** What a REST API answers, by its path: a status, a body and headers. */
	/** How many seconds LinkedIn's sign-in holds. */
	lasts = 5_184_000;
	rest: { [path: string]: { status?: number; body?: unknown; headers?: Record<string, string>; cut?: true } } = {};
	key = "good-key";
	/** The access tokens that count at the service with a sign-in. */
	readonly access = new Set<string>();
	refreshes = 0;
	/** The client ID of the app that is registered at own.example.com. */
	app = "my-app";
	registered: Json[] = [];
	/** Cloudflare: what it lets apps ask for, tools it refuses for a missing permission, and whether it wants a sign-in. */
	scopes: string[] = [];
	lacks: { [tool: string]: string } = {};
	open = false;
	#count = 0;
	#waiting = new Map<unknown, (result: Json) => void>();
	#server = http.createServer((request, response) => {
		void this.#serve(request, response).catch((error) => {
			console.error(error);
			response.writeHead(500).end();
		});
	});
	readonly #real = https.request;

	async install() {
		await new Promise<void>((resolve) => this.#server.listen(0, "127.0.0.1", resolve));
		// Never what keeps a process running.
		this.#server.unref();
		const { port } = this.#server.address() as AddressInfo;
		https.request = ((url: URL, { lookup: _lookup, ...options }: http.RequestOptions, done: () => void) =>
			http.request(
				{
					...options,
					host: "127.0.0.1",
					port,
					path: `${url.pathname}${url.search}`,
					headers: { ...(options.headers as http.OutgoingHttpHeaders), "x-host": url.host },
				},
				done,
			)) as unknown as typeof https.request;
	}
	uninstall() {
		https.request = this.#real;
		this.#server.closeAllConnections();
		this.#server.close();
	}
	to = (host: string) => this.hits.filter((hit) => hit.host === host);

	async #serve(request: IncomingMessage, response: ServerResponse) {
		let body = "";
		for await (const chunk of request) body += String(chunk);
		const host = String(request.headers["x-host"]);
		const { pathname, searchParams } = new URL(request.url ?? "/", `https://${host}`);
		this.hits.push({
			host,
			path: pathname,
			query: [...searchParams],
			method: request.method ?? "",
			headers: request.headers,
			body,
		});
		const json = (value: unknown, status = 200, headers: Record<string, string> = {}) =>
			void response.writeHead(status, { "content-type": "application/json", ...headers }).end(JSON.stringify(value));
		const bearer = request.headers.authorization?.replace("Bearer ", "") ?? "";
		switch (host) {
			case "integrations.sh":
				if (this.directoryDown) return void response.writeHead(503).end("down");
				if (pathname === "/api/search") return json(this.found);
				return json({ surfaces: [{ type: "mcp", url: "https://open.example.com/mcp", name: "Open MCP" }] });
			case "mcp.notion.com":
			case "open.example.com":
				return pathname === "/mcp" ? this.#mcp(body, response, json) : json({}, 404);
			case "key.example.com":
				if (pathname !== "/mcp") return json({}, 404);
				return request.headers["x-key"] === this.key ? this.#mcp(body, response, json) : json({}, 401);
			case "api.x.com": {
				if (pathname === "/2/tweets") {
					if (!this.access.has(bearer)) return json({}, 401);
					const { body: answer, cut, status } = this.rest[pathname] ?? { status: 404 };
					return cut ? void request.socket.destroy() : json(answer, status);
				}
				if (pathname.startsWith("/.well-known/oauth-protected-resource"))
					return json({ resource: "https://api.x.com/mcp", authorization_servers: ["https://api.x.com"] });
				if (pathname === "/.well-known/oauth-authorization-server")
					return json({
						issuer: "https://api.x.com",
						authorization_endpoint: "https://x.com/i/oauth2/authorize",
						token_endpoint: "https://api.x.com/2/oauth2/token",
						response_types_supported: ["code"],
						code_challenge_methods_supported: ["S256"],
						token_endpoint_auth_methods_supported: ["none", "client_secret_basic"],
					});
				if (pathname === "/2/oauth2/token") return this.#token(new URLSearchParams(body), json);
				if (pathname !== "/mcp") return json({}, 404);
				if (this.access.has(bearer)) return this.#mcp(body, response, json);
				const where = "https://api.x.com/.well-known/oauth-protected-resource/mcp";
				return json({}, 401, { "www-authenticate": `Bearer resource_metadata="${where}"` });
			}
			case "mcp.cloudflare.com": {
				if (pathname === "/.well-known/oauth-protected-resource/mcp")
					return json({
						resource: `https://${host}/mcp`,
						authorization_servers: [`https://${host}`],
						scopes_supported: ["user:read", "account:read"],
					});
				if (pathname === "/.well-known/oauth-authorization-server")
					return json({
						issuer: `https://${host}`,
						authorization_endpoint: `https://${host}/authorize`,
						token_endpoint: `https://${host}/token`,
						registration_endpoint: `https://${host}/register`,
						scopes_supported: this.scopes,
						response_types_supported: ["code"],
						code_challenge_methods_supported: ["S256"],
						token_endpoint_auth_methods_supported: ["none"],
					});
				if (pathname === "/register") return json({ ...(JSON.parse(body) as Json), client_id: "client-1" }, 201);
				if (pathname === "/token") return this.#token(new URLSearchParams(body), json);
				if (pathname !== "/mcp") return json({}, 404);
				const where = `resource_metadata="https://${host}/.well-known/oauth-protected-resource/mcp"`;
				if (!this.open && !this.access.has(bearer))
					return json({}, 401, { "www-authenticate": `Bearer ${where}, scope="user:read account:read"` });
				const { method, params } = (body ? JSON.parse(body) : {}) as { method?: string; params?: Json };
				const lacks = method === "tools/call" ? this.lacks[String(params?.name)] : undefined;
				if (lacks === undefined) return this.#mcp(body, response, json);
				return json({}, 403, {
					"www-authenticate": `Bearer error="insufficient_scope", scope="user:read account:read ${lacks}", ${where}`,
				});
			}
			case "www.linkedin.com": {
				if (pathname !== "/oauth/v2/accessToken") return json({}, 404);
				const form = new URLSearchParams(body);
				if (form.get("client_id") !== this.app || !form.get("client_secret"))
					return json({ error: "invalid_client" }, 401);
				// Sixty days and no way to renew, as for apps anybody can register there.
				const access = `access-${++this.#count}`;
				this.access.add(access);
				return json({ access_token: access, expires_in: this.lasts, scope: "openid,profile,w_member_social" });
			}
			case "api.linkedin.com": {
				if (pathname === "/") return json({}, 404);
				if (!this.access.has(bearer)) return json({}, 401);
				const { body: answer, cut, headers, status } = this.rest[pathname] ?? { status: 404 };
				if (cut) return void request.socket.destroy();
				return answer === undefined
					? void response.writeHead(status ?? 200, headers).end()
					: json(answer, status, headers);
			}
			case "own.example.com":
			case "sign.example.com": {
				const auth = host === "own.example.com" ? "https://own-auth.example.com" : "https://auth.example.com";
				if (pathname.startsWith("/.well-known/oauth-protected-resource"))
					return json({ resource: `https://${host}/mcp`, authorization_servers: [auth] });
				if (pathname !== "/mcp") return json({}, 404);
				if (this.access.has(bearer)) return this.#mcp(body, response, json);
				const where = `https://${host}/.well-known/oauth-protected-resource/mcp`;
				return json({}, 401, { "www-authenticate": `Bearer resource_metadata="${where}"` });
			}
			case "own-auth.example.com":
			case "auth.example.com": {
				if (pathname === "/.well-known/oauth-authorization-server")
					return json({
						issuer: `https://${host}`,
						authorization_endpoint: `https://${host}/authorize`,
						token_endpoint: `https://${host}/token`,
						...(host === "auth.example.com" ? { registration_endpoint: `https://${host}/register` } : {}),
						response_types_supported: ["code"],
						code_challenge_methods_supported: ["S256"],
						token_endpoint_auth_methods_supported: ["none"],
					});
				if (pathname === "/register") {
					const asked = JSON.parse(body) as Json;
					this.registered.push(asked);
					return json({ ...asked, client_id: "client-1" }, 201);
				}
				if (pathname !== "/token") return json({}, 404);
				const form = new URLSearchParams(body);
				if (host === "own-auth.example.com" && form.get("client_id") !== this.app)
					return json({ error: "invalid_client" }, 401);
				return this.#token(form, json);
			}
			case "books.example.com": {
				const { body: answer = {}, cut, headers, status } = this.rest[pathname] ?? { status: 404 };
				if (cut) return void request.socket.destroy();
				if (pathname !== "/api" && request.headers["x-key"] !== this.key) return json({}, 401);
				if (typeof answer === "string") return void response.writeHead(status ?? 200, headers).end(answer);
				return json(answer, status, headers);
			}
			case "away.example.com":
				return void response.writeHead(307, { location: "https://open.example.com/mcp" }).end();
			case "moved.example.com":
				if (pathname === "/old") return void response.writeHead(307, { location: "/new" }).end();
				return json({ path: pathname, query: [...searchParams] });
			case "plain.example.com":
				return void response.writeHead(200, { "content-type": "text/html" }).end("<h1>Hello</h1>");
			default:
				console.error(`No test may reach ${host}`);
				return void response.writeHead(502).end();
		}
	}

	/** Hands out a sign-in; the renewal before it no longer works then. */
	#token(form: URLSearchParams, json: (value: unknown, status?: number) => void) {
		if (form.get("grant_type") === "refresh_token") {
			this.refreshes++;
			if (form.get("refresh_token") !== `refresh-${this.#count}`) return json({ error: "invalid_grant" }, 400);
		}
		const access = `access-${++this.#count}`;
		this.access.add(access);
		return json({
			access_token: access,
			token_type: "Bearer",
			expires_in: 3600,
			refresh_token: `refresh-${this.#count}`,
		});
	}

	#mcp(body: string, response: ServerResponse, json: (value: unknown, status?: number) => void) {
		if (!body) return json({}, 405);
		const { id, method, params = {}, result } = JSON.parse(body) as Json & { params?: Json };
		if (method === undefined) {
			this.answers.push(result);
			response.writeHead(202).end();
			this.#waiting.get(id)?.(result as Json);
			return;
		}
		if (id === undefined) return void response.writeHead(202).end();
		const answer = (value: Json) => ({ jsonrpc: "2.0", id, result: value });
		if (method === "initialize")
			return json(
				answer({
					protocolVersion: params.protocolVersion,
					capabilities: { tools: {} },
					serverInfo: { name: "fake", title: "A\u202e fake\nserver", version: "1" },
				}),
			);
		if (method === "tools/list") return json(answer({ tools: this.tools }));
		if (method !== "tools/call") return json({ jsonrpc: "2.0", id, error: { code: -32601, message: "No" } });
		this.calls.push({ name: params.name, arguments: params.arguments });
		const done = (words: string) => answer({ content: [{ type: "text", text: words }] });
		const known = this.results[String(params.name)];
		if (params.name !== "change") return json(done(known === undefined ? "found it" : JSON.stringify(known)));
		// Asks while the call is out, on the call's own stream.
		response.writeHead(200, { "content-type": "text/event-stream" });
		const send = (value: unknown) => response.write(`event: message\ndata: ${JSON.stringify(value)}\n\n`);
		const asked = `ask-${this.calls.length}`;
		this.#waiting.set(asked, (given) => {
			send(done(given.action === "accept" ? "changed it" : "left it"));
			response.end();
		});
		send({ jsonrpc: "2.0", id: asked, method: "elicitation/create", params: QUESTION });
	}
}
