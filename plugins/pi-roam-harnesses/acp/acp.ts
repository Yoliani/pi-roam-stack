// One harness process, spoken to in the Agent Client Protocol: newline-delimited JSON-RPC over its stdio. The
// unmodified, installed harness resolves its own sign-in; nothing here reads or passes a credential.

import { commandVariable, HARNESSES, type Harness, type HarnessId } from "../harnesses.ts";
import { type Launch, launchHere, NotInstalled, type Pipe } from "./launch.ts";

export type Json = Record<string, unknown>;

/** What the process asks and tells. */
export type AcpHandlers = {
	/** A `session/update`, and the session it is of. */
	update(update: Json, session: string): void;
	/** A `session/request_permission`: answers the chosen option's id, `undefined` when cancelled. */
	permission(request: Json): Promise<string | undefined>;
	/** An `elicitation/create`: its answer as ACP has it. Without this it is told that forms aren't supported. */
	fields?(request: Json): Promise<Json>;
	/** The process ended on its own. */
	exited(why: string): void;
	/** An `mcp/message`: a request to an MCP server of ours, `id` the one of its message. Without this there is none. */
	mcp?(request: Json, id: unknown): Promise<Json>;
	/** Any other notification: its limits, for one. */
	told?(method: string, params: Json): void;
};

/** Who we are, to a harness. */
export const CLIENT_VERSION = "0.10.0";

/** A JSON-RPC error the harness answered. */
export class AcpError extends Error {
	readonly code: number;
	/** What else the harness told of it. */
	readonly data: unknown;
	constructor(code: number, message: string, data?: unknown) {
		super(message);
		this.code = code;
		this.data = data;
	}
}

/** ACP's error code for an agent that isn't signed in. */
export const AUTH_REQUIRED = -32000;

/** How much of stderr an exit's reason quotes. */
const STDERR_KEPT = 2_000;

export const asRecord = (value: unknown): Json =>
	typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : {};
export const asText = (value: unknown): string => (typeof value === "string" ? value : "");
export const asList = (value: unknown): Json[] => (Array.isArray(value) ? value.map(asRecord) : []);

/** The command line that starts harness `id`: its variable's words (split at spaces) when set, else its own. */
export function commandOf(id: HarnessId): readonly string[] {
	const set = process.env[commandVariable(id)]?.trim();
	return set ? set.split(/\s+/) : HARNESSES[id].command;
}

export class AcpProcess {
	readonly #handlers: AcpHandlers;
	readonly #harness: Harness;
	readonly #waiting = new Map<number, { resolve(value: Json): void; reject(error: Error): void }>();
	/** What is sent before the program started. */
	#queued: string[] = [];
	#pipe: Pipe | undefined;
	#next = 0;
	#stderr = "";
	#rest = "";
	#ended = false;
	/** A key it was given; `""`: none. */
	#hidden = "";

	constructor(harness: HarnessId, cwd: string, handlers: AcpHandlers, launch: Launch = launchHere) {
		this.#handlers = handlers;
		this.#harness = HARNESSES[harness];
		void this.#run(commandOf(harness), cwd, launch);
	}

	async #run(argv: readonly string[], cwd: string, launch: Launch): Promise<void> {
		const { title, install } = this.#harness;
		const out = new TextDecoder();
		const err = new TextDecoder();
		try {
			const pipe = await launch(argv, cwd, {
				stdout: (bytes) => this.#read(out.decode(bytes, { stream: true })),
				stderr: (bytes) => {
					this.#stderr = this.#without(this.#stderr + err.decode(bytes, { stream: true })).slice(-STDERR_KEPT);
				},
			});
			// Closed while it started: nobody else will end it.
			if (this.#ended) pipe.close();
			this.#pipe = pipe;
			for (const line of this.#queued.splice(0)) pipe.write(line);
			const how = await pipe.exited;
			if (how === "exit 127") throw new NotInstalled(argv[0]);
			this.#end(`${title} ended (${how}). ${this.#stderr}`.trim());
		} catch (error) {
			this.#end(
				error instanceof NotInstalled
					? `${title} couldn't start: \`${argv[0]}\` isn't installed on this machine, or isn't on its PATH. Install ${install}.`
					: `${title} couldn't start or was lost: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	}

	#read(text: string): void {
		const lines = (this.#rest + text).split("\n");
		this.#rest = lines.pop() ?? "";
		for (const line of lines) this.#line(this.#without(line));
	}

	/** Takes `key` out of all it says from now on, errors too: a program may repeat what it was given. */
	hide(key: string): void {
		this.#hidden = key;
	}

	#without(text: string): string {
		return this.#hidden === "" ? text : text.replaceAll(this.#hidden, "[hidden]");
	}

	/** The full path the program runs in, once it answered; `undefined`: the folder asked for. */
	get folder(): string | undefined {
		return this.#pipe?.folder;
	}

	/** `answered` hears of the answer before anything the program told after it is read. */
	request(method: string, params: Json, answered: (result: Json) => void = () => {}): Promise<Json> {
		if (this.#ended) return Promise.reject(new Error(`${this.#harness.title} ended.`));
		const id = ++this.#next;
		return new Promise((resolve, reject) => {
			this.#waiting.set(id, {
				resolve: (value) => {
					resolve(value);
					answered(value);
				},
				reject,
			});
			this.#send({ id, method, params });
		});
	}

	notify(method: string, params: Json): void {
		if (!this.#ended) this.#send({ method, params });
	}

	/** Ends the process: asked first, killed if it stays. `why`: what a turn under way fails with. */
	close(why = `${this.#harness.title} was closed.`): void {
		if (this.#ended) return;
		this.#ended = true;
		this.#rejectAll(why);
		this.#pipe?.close();
	}

	#send(message: Json): void {
		const line = `${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`;
		if (this.#pipe === undefined) this.#queued.push(line);
		else this.#pipe.write(line);
	}

	#line(line: string): void {
		if (this.#ended) return;
		let message: Json;
		try {
			message = asRecord(JSON.parse(line));
		} catch {
			return; // A stray line of text is no message.
		}
		if (typeof message.method === "string") {
			this.#asked(message.method, message);
			return;
		}
		const waiting = this.#waiting.get(Number(message.id));
		if (waiting === undefined) return;
		this.#waiting.delete(Number(message.id));
		if (message.error === undefined) {
			waiting.resolve(asRecord(message.result));
			return;
		}
		const { code, message: text, data } = asRecord(message.error);
		// Adapters put the real reason in `data` and answer "Internal error".
		const detail = asText(asRecord(data).message);
		const said = [asText(text), detail].filter((one) => one !== "").join(": ");
		waiting.reject(new AcpError(Number(code), said || `${this.#harness.title} refused the request.`, data));
	}

	#asked(method: string, { id, params }: Json): void {
		if (method === "session/update") {
			this.#handlers.update(asRecord(asRecord(params).update), asText(asRecord(params).sessionId));
			return;
		}
		if (id === undefined) return void this.#handlers.told?.(method, asRecord(params));
		if (method === "elicitation/create" && this.#handlers.fields !== undefined) {
			this.#handlers
				.fields(asRecord(params))
				.catch(() => ({ action: "cancel" }))
				.then((result) => {
					if (!this.#ended) this.#send({ id, result });
				});
			return;
		}
		if (method === "mcp/message" && this.#handlers.mcp !== undefined) {
			this.#handlers.mcp(asRecord(params), id).then(
				(result) => {
					if (!this.#ended) this.#send({ id, result });
				},
				(error: unknown) => {
					const code = error instanceof AcpError ? error.code : -32603;
					const message = error instanceof Error ? error.message : String(error);
					if (!this.#ended) this.#send({ id, error: { code, message } });
				},
			);
			return;
		}
		if (method !== "session/request_permission") {
			this.#send({ id, error: { code: -32601, message: `Not supported: ${method}` } });
			return;
		}
		const answer = (outcome: Json) => {
			if (!this.#ended) this.#send({ id, result: { outcome } });
		};
		this.#handlers.permission(asRecord(params)).then(
			(option) =>
				answer(option === undefined ? { outcome: "cancelled" } : { outcome: "selected", optionId: option }),
			() => answer({ outcome: "cancelled" }),
		);
	}

	#end(why: string): void {
		if (this.#ended) return;
		this.#ended = true;
		this.#rejectAll(why);
		this.#handlers.exited(why);
	}

	#rejectAll(why: string): void {
		for (const { reject } of this.#waiting.values()) reject(new Error(why));
		this.#waiting.clear();
	}
}

/** The handshake: Pi Roam as the client. The harness uses its own tools, never the client's. */
export function initialize(process: AcpProcess, asksFields = false, more: Json = {}): Promise<Json> {
	return process.request("initialize", {
		protocolVersion: 1,
		clientInfo: { name: "pi-roam-harnesses", title: "Pi Roam", version: CLIENT_VERSION },
		clientCapabilities: {
			fs: { readTextFile: false, writeTextFile: false },
			terminal: false,
			...(asksFields && { elicitation: { form: {} } }),
			...more,
		},
	});
}

/** Whether an error says the harness isn't signed in. */
export const signedOut = (error: unknown): boolean =>
	error instanceof AcpError && (error.code === AUTH_REQUIRED || /auth/i.test(error.message));

/** The code Claude Code's adapter gives a used-up plan. */
const LIMIT_REACHED = -32003;

const limited = (error: unknown): boolean =>
	error instanceof AcpError &&
	(error.code === LIMIT_REACHED || /usage limit|rate.?limit|quota|limit reached|out of credits/i.test(error.message));

/** When a used-up plan starts again, where the harness told it (`resetsAt`, in seconds). */
function resetOf(data: unknown): string {
	const at = /"resets_?at":(\d{9,11})\b/i.exec(JSON.stringify(data ?? null))?.[1];
	if (at === undefined) return "";
	return ` It starts again on ${new Date(Number(at) * 1_000).toISOString().slice(0, 16).replace("T", " at ")} UTC.`;
}

/** Why a turn failed, in words that say what to do. */
export function explained(harness: HarnessId, error: unknown): string {
	const { title, login, billing } = HARNESSES[harness];
	const said = error instanceof Error ? error.message : String(error);
	if (limited(error))
		return `${title} has used up its limit (${billing}).${resetOf((error as AcpError).data)} Wait for that, or choose another model or harness. It said: ${said}`;
	if (signedOut(error))
		return `${title} isn't signed in on the machine it works on, or its model isn't (${said}). Run \`${login}\` in a terminal there, or choose another model, then send again.`;
	return said;
}
