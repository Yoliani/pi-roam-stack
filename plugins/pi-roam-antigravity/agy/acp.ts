// One `agy acp` process, spoken to in the Agent Client Protocol: newline-delimited JSON-RPC over its stdio. The
// unmodified, installed Antigravity CLI resolves its own sign-in; nothing here reads or passes a credential.

import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { createInterface } from "node:readline";

export type Json = Record<string, unknown>;

/** What the process asks and tells. */
export type AcpHandlers = {
	/** A `session/update`. */
	update(update: Json): void;
	/** A `session/request_permission`: answers the chosen option's id, `undefined` when cancelled. */
	permission(request: Json): Promise<string | undefined>;
	/** The process ended on its own. */
	exited(why: string): void;
};

/** A JSON-RPC error `agy` answered. */
export class AcpError extends Error {
	readonly code: number;
	constructor(code: number, message: string) {
		super(message);
		this.code = code;
	}
}

/** ACP's error code for a session the agent doesn't have. */
export const NOT_FOUND = -32002;
/** ACP's error code for an agent that isn't signed in. */
export const AUTH_REQUIRED = -32000;

/** `agy` gets a process group of its own: what it started must end with it. */
const GROUP = process.platform !== "win32";

/** How much of stderr an exit's reason quotes. */
const STDERR_KEPT = 2_000;

export const asRecord = (value: unknown): Json =>
	typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : {};
export const asText = (value: unknown): string => (typeof value === "string" ? value : "");
export const asList = (value: unknown): Json[] => (Array.isArray(value) ? value.map(asRecord) : []);

/** The command: `agy` on the `PATH`, or the one `PI_ANTIGRAVITY_COMMAND` names. */
const command = () => process.env.PI_ANTIGRAVITY_COMMAND || "agy";

export class AcpProcess {
	readonly #child: ChildProcessWithoutNullStreams;
	readonly #handlers: AcpHandlers;
	readonly #waiting = new Map<number, { resolve(value: Json): void; reject(error: Error): void }>();
	#next = 0;
	#stderr = "";
	#ended = false;

	constructor(cwd: string, handlers: AcpHandlers) {
		this.#handlers = handlers;
		this.#child = spawn(command(), ["acp"], { cwd, detached: GROUP, stdio: ["pipe", "pipe", "pipe"] });
		this.#child.on("error", (error: NodeJS.ErrnoException) =>
			this.#end(
				error.code === "ENOENT"
					? "The Antigravity CLI (agy) isn't installed on this device, or isn't on Pi's PATH. See https://antigravity.google/docs/getting-started."
					: `The Antigravity CLI couldn't start: ${error.message}`,
			),
		);
		this.#child.on("close", (code, signal) =>
			this.#end(`The Antigravity CLI ended (${signal ?? `exit ${code}`}). ${this.#stderr}`.trim()),
		);
		// A write to a process that just ended: `close` tells it.
		this.#child.stdin.on("error", () => {});
		this.#child.stderr.setEncoding("utf8");
		this.#child.stderr.on("data", (text: string) => {
			this.#stderr = (this.#stderr + text).slice(-STDERR_KEPT);
		});
		createInterface({ input: this.#child.stdout }).on("line", (line) => this.#line(line));
	}

	request(method: string, params: Json): Promise<Json> {
		if (this.#ended) return Promise.reject(new Error("The Antigravity CLI ended."));
		const id = ++this.#next;
		return new Promise((resolve, reject) => {
			this.#waiting.set(id, { resolve, reject });
			this.#send({ id, method, params });
		});
	}

	notify(method: string, params: Json): void {
		if (!this.#ended) this.#send({ method, params });
	}

	/** Ends the process: asked first, killed if it stays. */
	close(): void {
		if (this.#ended) return;
		this.#ended = true;
		this.#rejectAll("The Antigravity CLI was closed.");
		this.#child.stdin.end();
		this.#child.kill("SIGTERM");
		const kill = setTimeout(() => this.#killAll(), 5_000);
		kill.unref();
		this.#child.once("close", () => clearTimeout(kill));
	}

	#killAll(): void {
		const { pid } = this.#child;
		try {
			if (GROUP && pid !== undefined) process.kill(-pid, "SIGKILL");
			else this.#child.kill("SIGKILL");
		} catch {
			// It ended meanwhile.
		}
	}

	#send(message: Json): void {
		this.#child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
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
		const { code, message: text } = asRecord(message.error);
		waiting.reject(new AcpError(Number(code), asText(text) || "The Antigravity CLI refused the request."));
	}

	#asked(method: string, { id, params }: Json): void {
		if (method === "session/update") {
			this.#handlers.update(asRecord(asRecord(params).update));
			return;
		}
		if (id === undefined) return;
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

/** The handshake: Pi Roam as the client. Antigravity uses its own tools or an MCP server's, never the client's. */
export function initialize(agy: AcpProcess): Promise<Json> {
	return agy.request("initialize", {
		protocolVersion: 1,
		clientInfo: { name: "pi-roam-antigravity", title: "Pi Roam", version: "0.3.0" },
		clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
	});
}

/** Why a turn failed, in words that say what to do. */
export function explained(error: unknown): string {
	if (error instanceof AcpError && error.code === AUTH_REQUIRED)
		return "Antigravity isn't signed in on this device. Run `agy login` in a terminal, then send again.";
	return error instanceof Error ? error.message : String(error);
}
