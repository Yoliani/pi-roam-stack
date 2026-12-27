// A Google of the test's own, in place of `fetch`: its sign-in and its two MCP servers, as strict as the real ones
// about what Pi must send. Any other address fails, so no test reaches the network.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

type Json = Record<string, unknown>;
export interface Call {
	readonly name: string;
	readonly arguments: Json;
	readonly inputResponses?: Json;
	readonly requestState?: string;
}

/** The file Google Cloud gives for a client. */
export const clientFile = (secret = CLIENT.secret) =>
	JSON.stringify({ installed: { client_id: CLIENT.id, client_secret: secret } });
export const CLIENT = { id: "test-client.apps.googleusercontent.com", secret: "test-secret-value" };

const tool = (name: string) => ({ name, description: `Does ${name}`, inputSchema: { type: "object", properties: {} } });
export const text = (value: string, more: Json = {}) => ({
	resultType: "complete",
	content: [{ type: "text", text: value }],
	...more,
});
export const question = (values: string[], state: string, title = "Allow Pi to use this?") => ({
	resultType: "input_required",
	requestState: state,
	inputRequests: {
		approval_choice: {
			method: "elicitation/create",
			params: {
				mode: "form",
				message: "**Read** a mail",
				requestedSchema: {
					type: "object",
					required: ["approval_choice"],
					properties: {
						approval_choice: { type: "string", title, enum: values, enumNames: values.map((v) => `Label ${v}`) },
					},
				},
			},
		},
	},
});

export class FakeGoogle {
	readonly calls: Call[] = [];
	/** Whose account each call used. */
	readonly used: string[] = [];
	readonly tokenRequests: Record<string, string>[] = [];
	readonly authorized: URL[] = [];
	/** What the next calls answer, in order. */
	answers: Json[] = [];
	/** Answers as a stream of events, as the real servers may. */
	stream = false;
	grant: string | undefined;
	/** The drafts there are, by id, as Google says them, each with what is attached. */
	readonly drafts = new Map<string, Json & { messageId: string; files?: string[] }>();
	/** What becomes of the next mail to go out: it never answers, the line breaks, or a status without an answer. */
	breaks: "hangs" | "line" | number | undefined;
	refreshFails = false;
	expiresIn = 3600;
	/** Who is signed in at Google in the browser. */
	address = "me@example.com";
	/** Whose each access and refresh token is. */
	readonly #access = new Map<string, string>();
	readonly #refresh = new Map<string, string>();
	#count = 0;
	#challenge = "";
	readonly #real = globalThis.fetch;

	install() {
		globalThis.fetch = async (input, init) => {
			const url = new URL(input instanceof Request ? input.url : input);
			if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return this.#real(input, init);
			if (url.href === "https://oauth2.googleapis.com/token")
				return this.#token(new URLSearchParams(String(init?.body)));
			if (url.hostname === "gmailmcp.googleapis.com" || url.hostname === "drivemcp.googleapis.com")
				return this.#mcp(url, init);
			if (url.hostname === "gmail.googleapis.com" || url.hostname === "www.googleapis.com")
				return this.#account(url, init);
			throw new Error(`No test may reach ${url.host}`);
		};
	}
	/** Someone who signed in before the test. */
	signedIn(address: string): string {
		const access = `access-${address}`;
		this.#access.set(access, address);
		this.#refresh.set(`refresh-${address}`, address);
		return access;
	}
	uninstall() {
		globalThis.fetch = this.#real;
	}
	/** Every access token stops working, as after an hour. */
	expire() {
		this.#access.clear();
	}
	/** The person allows it on Google's page: the browser goes back to Pi. */
	async allow(authUrl: string, state?: string) {
		const url = new URL(authUrl);
		this.authorized.push(url);
		this.#challenge = url.searchParams.get("code_challenge") ?? "";
		const back = new URL(url.searchParams.get("redirect_uri") ?? "");
		back.searchParams.set("state", state ?? url.searchParams.get("state") ?? "");
		back.searchParams.set("code", "a-code");
		return this.#real(back);
	}

	#token(form: URLSearchParams): Response {
		const asked = Object.fromEntries(form);
		this.tokenRequests.push(asked);
		assert.equal(asked.client_id, CLIENT.id);
		if (asked.client_secret !== CLIENT.secret) return Response.json({ error: "invalid_client" }, { status: 401 });
		const access = `access-${++this.#count}`;
		if (asked.grant_type === "refresh_token") {
			if (this.refreshFails) return Response.json({ error: "invalid_grant" }, { status: 400 });
			assert.match(asked.refresh_token ?? "", /^refresh-/);
			this.#access.set(access, this.#refresh.get(asked.refresh_token ?? "") ?? "");
			return Response.json({ access_token: access, expires_in: this.expiresIn });
		}
		assert.equal(
			createHash("sha256")
				.update(asked.code_verifier ?? "")
				.digest("base64url"),
			this.#challenge,
			"PKCE",
		);
		this.#access.set(access, this.address);
		this.#refresh.set(`refresh-${this.#count}`, this.address);
		return Response.json({
			access_token: access,
			refresh_token: `refresh-${this.#count}`,
			expires_in: this.expiresIn,
			scope: this.grant ?? this.authorized.at(-1)?.searchParams.get("scope"),
		});
	}

	#account(url: URL, init?: RequestInit): Response {
		const token = new Headers(init?.headers).get("authorization")?.replace("Bearer ", "") ?? "";
		const emailAddress = this.#access.get(token);
		if (emailAddress === undefined) return new Response("no", { status: 401 });
		if (url.pathname === "/gmail/v1/users/me/profile") return Response.json({ emailAddress });
		assert.equal(url.pathname, "/drive/v3/about");
		return Response.json({ user: { emailAddress } });
	}

	/** How many mails went out, or may have. */
	get sent() {
		return this.calls.filter(({ name }) => name === "send_message");
	}
	#draft({ arguments: args, name }: Call): Json | undefined {
		if (name === "get_draft") {
			assert.equal(args.messageFormat, "FULL_CONTENT");
			const { files: _files, ...draft } = this.drafts.get(String(args.draftId)) ?? { messageId: "" };
			return text(JSON.stringify(draft));
		}
		const draft = [...this.drafts.values()].find(({ messageId }) => messageId === args.messageId);
		if (name !== "get_message" || !draft) return undefined;
		assert.notEqual(args.messageFormat, "MINIMAL", "that says nothing of attachments");
		const attachments = (draft.files ?? []).map((filename) => ({ filename }));
		return text(JSON.stringify({ id: draft.messageId, attachments }));
	}

	async #mcp(url: URL, init?: RequestInit): Promise<Response> {
		assert.equal(url.pathname, "/mcp/v1", "the address where Google asks");
		const headers = new Headers(init?.headers);
		const whose = this.#access.get((headers.get("authorization") ?? "").replace("Bearer ", ""));
		if (whose === undefined) return new Response("no", { status: 401 });
		const { id, method, params } = JSON.parse(String(init?.body)) as { id: number; method: string; params: Json };
		assert.equal(headers.get("mcp-protocol-version"), "2026-07-28");
		assert.equal(headers.get("mcp-method"), method);
		assert.match(headers.get("accept") ?? "", /application\/json.*text\/event-stream/);
		const meta = params._meta as Json;
		assert.equal(meta["io.modelcontextprotocol/protocolVersion"], "2026-07-28");
		assert.deepEqual(meta["io.modelcontextprotocol/clientCapabilities"], { elicitation: { form: {} } });
		let result: Json;
		if (method === "tools/list") {
			const names = url.hostname.startsWith("gmail")
				? [
						"search_threads",
						"get_thread",
						"create_draft",
						"send_message",
						"trash_message",
						"label_message",
						"update_draft",
					]
				: ["search_files", "read_file_content", "share_file", "trash_file", "create_file"];
			result = { resultType: "complete", tools: names.map(tool) };
		} else {
			assert.equal(method, "tools/call");
			assert.equal(headers.get("mcp-name"), params.name);
			const { _meta, ...call } = params;
			this.calls.push(call as unknown as Call);
			this.used.push(whose);
			const breaks = params.name === "send_message" ? this.breaks : undefined;
			if (breaks !== undefined) this.breaks = undefined;
			if (breaks === "line") throw new TypeError("fetch failed");
			if (breaks === "hangs")
				await new Promise((_resolve, reject) => {
					init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
				});
			if (typeof breaks === "number") return new Response("no", { status: breaks });
			result = this.#draft(call as unknown as Call) ?? this.answers.shift() ?? text("Nothing more");
		}
		const body = JSON.stringify({ jsonrpc: "2.0", id, result });
		return this.stream
			? new Response(`event: message\ndata: ${body}\n\n`, { headers: { "Content-Type": "text/event-stream" } })
			: new Response(body, { headers: { "Content-Type": "application/json" } });
	}
}
