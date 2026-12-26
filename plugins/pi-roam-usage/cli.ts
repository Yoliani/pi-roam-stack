// Asks each agent's own CLI for its plan limits, on this Pi's machine: Claude Code and Codex over the protocols their
// editors speak, Antigravity with its `usage` command. No prompt is sent, so a read costs nothing of the limits, and no
// credential is read here: each CLI uses its own sign-in.

import { type ChildProcess, spawn } from "node:child_process";
import { homedir, tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { createInterface } from "node:readline";
import type { AgentId, Problem } from "./contract.ts";
import { antigravityLimits, claudeLimits, codexLimits, type Limits } from "./parse.ts";

/** The limits were not read, and why. */
export class UsageError extends Error {
	readonly problem: Problem;
	constructor(kind: Problem["kind"], detail = "") {
		super(detail === "" ? kind : detail);
		this.problem = { kind, detail: detail.slice(0, 500) };
	}
}

export type Options = {
	readonly env?: NodeJS.ProcessEnv;
	readonly timeoutMs?: number;
};

/** Reads one agent's limits; throws a `UsageError`. */
export const READERS: Readonly<Record<AgentId, (options?: Options) => Promise<Limits>>> = {
	claude: async (options) => {
		const answer = await converse("claude", CLAUDE_ARGS, options, (send) => {
			const ask = (request_id: string, request: object) => send({ type: "control_request", request_id, request });
			ask("init", { subtype: "initialize" });
			return (message, done, fail) => {
				if (message.type !== "control_response") return;
				const response = (message.response ?? {}) as {
					request_id?: string;
					subtype?: string;
					error?: string;
					response?: unknown;
				};
				if (response.subtype !== "success") {
					const said = String(response.error ?? "");
					// A CLI from before the request names it back.
					fail(new UsageError(/unsupported|unknown|unrecognized/i.test(said) ? "outdated" : "failed", said));
				} else if (response.request_id === "init") {
					// Without the scan of past conversations, which can take a minute.
					ask("usage", { subtype: "get_usage", skip_behaviors: true });
				} else done(response.response);
			};
		});
		const limits = claudeLimits(answer);
		if (limits === undefined) throw new UsageError((await claudeSignedIn(options)) ? "no-limits" : "signed-out");
		return limits;
	},
	codex: async (options) => {
		const answer = await converse("codex", ["app-server"], options, (send) => {
			send({
				id: 1,
				method: "initialize",
				params: { clientInfo: { name: "pi_roam_usage", title: "Pi Roam usage", version: "0.1.0" } },
			});
			return (message, done, fail) => {
				// Not `=== undefined`: JSON-RPC lets an answer that went well carry `error: null`.
				if (message.error != null) {
					const said = String((message.error as { message?: string }).message ?? "");
					if (/chatgpt authentication required/i.test(said)) fail(new UsageError("no-limits", said));
					else if (/authentication|not logged in|log ?in|unauthorized|401/i.test(said))
						fail(new UsageError("signed-out", said));
					else fail(new UsageError("failed", said));
				} else if (message.id === 1) {
					send({ method: "initialized" });
					send({ id: 2, method: "account/rateLimits/read" });
				} else if (message.id === 2) done(message.result);
			};
		});
		return codexLimits(answer);
	},
	antigravity: async (options) => {
		const { stdout, stderr } = await run("agy", ["usage", "--json"], options);
		const limits = antigravityLimits(parsed(stdout));
		if (limits !== undefined) return limits;
		if (/sign in|log ?in|unauthenticated/i.test(stderr)) throw new UsageError("signed-out", lastLine(stderr));
		if (/unexpected argument|unknown command/i.test(stderr)) throw new UsageError("outdated", lastLine(stderr));
		throw new UsageError("failed", lastLine(stderr));
	},
};

/** Claude Code as an editor starts it, without the owner's settings, hooks and MCP servers, and leaving no conversation. */
const CLAUDE_ARGS = [
	"-p",
	"--input-format",
	"stream-json",
	"--output-format",
	"stream-json",
	"--verbose",
	"--no-session-persistence",
	"--strict-mcp-config",
	"--setting-sources",
	"",
];

async function claudeSignedIn(options: Options | undefined): Promise<boolean> {
	const { stdout } = await run("claude", ["auth", "status"], options);
	return (parsed(stdout) as { loggedIn?: unknown } | undefined)?.loggedIn === true;
}

const TIMEOUT_MS = 30_000;
/** How long a CLI that answered may take to end by itself before it is killed. */
const LEAVE_MS = 5_000;

/** Where the CLIs usually are: a desktop app's own PATH has none of these. */
const PLACES = [
	join(homedir(), ".local/bin"),
	"/opt/homebrew/bin",
	"/usr/local/bin",
	join(homedir(), ".bun/bin"),
	join(homedir(), ".npm-global/bin"),
];

function start(command: string, args: readonly string[], { env = process.env }: Options = {}) {
	return spawn(command, args, {
		// No project's folder: nothing of one is read.
		cwd: tmpdir(),
		env: { ...env, PATH: [env.PATH ?? "", ...PLACES].join(delimiter), NO_COLOR: "1" },
		stdio: ["pipe", "pipe", "pipe"],
		// A group of its own, so `end` reaches what it started too.
		detached: GROUPS,
	});
}

const GROUPS = process.platform !== "win32";

/** Kills a CLI with what it started: an npm install of one is a script that runs the program and waits for it. */
function end(child: ChildProcess): void {
	if (child.pid === undefined) return;
	try {
		if (GROUPS) process.kill(-child.pid, "SIGKILL");
		else child.kill("SIGKILL");
	} catch {
		// It ended by itself meanwhile.
	}
}

type Message = { readonly [key: string]: unknown };
type Listener = (message: Message, done: (answer: unknown) => void, fail: (error: UsageError) => void) => void;

/**
 * Starts `command` and talks JSON lines with it: `talk` sends the first and answers what hears each reply, until it is
 * `done`. The CLI is then left to end by itself, as its input closed.
 */
function converse(
	command: string,
	args: readonly string[],
	options: Options | undefined,
	talk: (send: (message: object) => void) => Listener,
): Promise<unknown> {
	return new Promise((resolve, reject) => {
		const child = start(command, args, options);
		let stderr = "";
		let settled = false;
		const settle = (finish: () => void) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			child.stdin.end();
			const leave = setTimeout(() => end(child), LEAVE_MS);
			child.once("close", () => clearTimeout(leave));
			finish();
		};
		const fail = (error: UsageError) => settle(() => reject(error));
		const timer = setTimeout(
			() => fail(new UsageError("failed", `${command} did not answer in time`)),
			options?.timeoutMs ?? TIMEOUT_MS,
		);
		child.on("error", (error) => fail(spawnError(command, error)));
		child.on("close", () => fail(new UsageError("failed", lastLine(stderr) || `${command} ended without an answer`)));
		child.stderr.setEncoding("utf8").on("data", (text: string) => {
			stderr = (stderr + text).slice(-10_000);
		});
		// A child that ended before reading its input: its end says why.
		child.stdin.on("error", () => undefined);
		const hear = talk((message) => child.stdin.write(`${JSON.stringify(message)}\n`));
		createInterface({ input: child.stdout }).on("line", (line) => {
			const message = parsed(line);
			if (settled || typeof message !== "object" || message === null) return;
			try {
				hear(message as Message, (answer) => settle(() => resolve(answer)), fail);
			} catch (error) {
				// Thrown in a stream's listener it would be the server's own crash: these CLIs' messages may change.
				fail(new UsageError("failed", `${command} answered in an unknown way: ${String(error)}`));
			}
		});
	});
}

/** Runs `command` to its end with no input. */
function run(
	command: string,
	args: readonly string[],
	options: Options | undefined,
): Promise<{ readonly stdout: string; readonly stderr: string }> {
	return new Promise((resolve, reject) => {
		const child = start(command, args, options);
		let stdout = "";
		let stderr = "";
		const timer = setTimeout(() => {
			end(child);
			reject(new UsageError("failed", `${command} did not answer in time`));
		}, options?.timeoutMs ?? TIMEOUT_MS);
		child.on("error", (error) => {
			clearTimeout(timer);
			reject(spawnError(command, error));
		});
		child.on("close", () => {
			clearTimeout(timer);
			resolve({ stdout, stderr });
		});
		child.stdout.setEncoding("utf8").on("data", (text: string) => {
			stdout += text;
		});
		child.stderr.setEncoding("utf8").on("data", (text: string) => {
			stderr += text;
		});
		child.stdin.on("error", () => undefined);
		child.stdin.end();
	});
}

function spawnError(command: string, error: NodeJS.ErrnoException): UsageError {
	return error.code === "ENOENT"
		? new UsageError("not-installed", `${command} is not installed`)
		: new UsageError("failed", error.message);
}

const lastLine = (text: string) => text.trim().split("\n").at(-1) ?? "";

function parsed(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}
