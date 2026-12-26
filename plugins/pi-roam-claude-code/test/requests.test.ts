// Requests through a fake `claude` (`fake-claude.mjs`) and a fake Anthropic API on this machine: an answer, a plan
// limit, a CLI that dies while it is written to, and what is left when a session's worker ends.

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { registerHooks } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { cleanupSessionResources } from "@earendil-works/pi-roam/v1/worker";

// `pluginFile` answers only in a plugin Pi loaded: here it is the file in this folder.
const ROOT = new URL("../", import.meta.url).href;
registerHooks({
	resolve: (specifier, context, next) =>
		specifier === "@earendil-works/chord/plugins"
			? {
					url: `data:text/javascript,${encodeURIComponent(`import { fileURLToPath } from "node:url"; export const pluginFile = (path) => fileURLToPath(new URL(path, ${JSON.stringify(ROOT)}));`)}`,
					shortCircuit: true,
				}
			: next(specifier, context),
});
const { cachedClaudeProcessCount, closeClaudeProcesses, runClaudeRequest } = await import(
	"../claude-code/claude-cli.ts"
);
const { endProvider } = await import("../claude-code/provider.ts");

let folder: string;
let api: Server;
let limited: Record<string, string> | undefined;
let tmpBefore: string | undefined;

const EVENTS = [
	{
		type: "message_start",
		message: {
			id: "m1",
			type: "message",
			role: "assistant",
			content: [],
			usage: { input_tokens: 1, output_tokens: 1 },
		},
	},
	{ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
	{ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Hello" } },
	{ type: "content_block_stop", index: 0 },
	{ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 2 } },
	{ type: "message_stop" },
];

beforeEach(async () => {
	folder = mkdtempSync(join(tmpdir(), "claude-code-requests-"));
	tmpBefore = process.env.TMPDIR;
	process.env.TMPDIR = folder;
	limited = undefined;
	api = createServer((request, response) => {
		request.resume().on("end", () => {
			if (limited !== undefined) {
				response.writeHead(429, { "content-type": "application/json", ...limited });
				response.end(
					JSON.stringify({
						type: "error",
						error: { type: "rate_limit_error", message: "This request would exceed your account's rate limit." },
					}),
				);
				return;
			}
			response.writeHead(200, { "content-type": "text/event-stream" });
			response.end(EVENTS.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""));
		});
	});
	await new Promise<void>((resolve) => api.listen(0, "127.0.0.1", resolve));
});
afterEach(async () => {
	await closeClaudeProcesses();
	api.closeAllConnections();
	await new Promise((resolve) => api.close(resolve));
	if (tmpBefore === undefined) delete process.env.TMPDIR;
	else process.env.TMPDIR = tmpBefore;
	rmSync(folder, { recursive: true, force: true });
});

const user = (text: string, shouldQuery?: false) => ({
	type: "user" as const,
	message: { role: "user" as const, content: [{ type: "text", text }] },
	...(shouldQuery === undefined ? {} : { shouldQuery }),
});
const ask = (frames: Parameters<typeof runClaudeRequest>[0]["frames"], env: Record<string, string> = {}) =>
	runClaudeRequest({
		model: "opus",
		cwd: folder,
		frames,
		systemPrompt: "Be Pi.",
		manifest: [],
		extraBody: {},
		timeoutMs: 10_000,
		upstreamUrl: `http://127.0.0.1:${(api.address() as AddressInfo).port}`,
		sessionId: "s1",
		env: { PI_CLAUDE_CODE_COMMAND: fileURLToPath(new URL("fake-claude.mjs", import.meta.url)), ...env },
	});
const folders = () => readdirSync(folder).filter((name) => name.startsWith("pi-claude-code-"));

// First: a worker looks once, at its first request.
it("removes the folders that killed workers left, once they are a day old", async () => {
	const old = join(folder, "pi-claude-code-old");
	const recent = join(folder, "pi-claude-code-recent");
	mkdirSync(old);
	mkdirSync(recent);
	writeFileSync(join(old, "system.md"), "secret plan");
	const past = Date.now() / 1_000 - 2 * 86_400;
	utimesSync(old, past, past);
	await ask([user("hi")]);
	assert.deepEqual([existsSync(old), existsSync(recent)], [false, true]);
});

it("answers through Claude Code, and leaves neither process nor folder when the session's worker ends", async () => {
	const { message } = await ask([user("hi")]);
	assert.deepEqual(message.content, [{ type: "text", text: "Hello" }]);
	assert.equal(folders().length, 1);
	cleanupSessionResources("s1");
	// The worker may exit right after: what is left to do later is not done.
	assert.deepEqual(folders(), []);
	assert.equal(cachedClaudeProcessCount(), 0);
});

it("says that the plan's limit is reached and when it resets, in words Pi doesn't retry", async () => {
	const reset = Math.floor(Date.now() / 1_000) + 3_600;
	limited = { "anthropic-ratelimit-unified-status": "rejected", "anthropic-ratelimit-unified-reset": String(reset) };
	await assert.rejects(ask([user("hi")]), (error: Error) => {
		assert.match(error.message, /billing: your Claude plan's usage limit is reached/);
		assert.match(error.message, new RegExp(`resets .*${new Date(reset * 1_000).getFullYear()}`));
		return true;
	});
	// A passing throttle stays one Pi tries again.
	limited = {};
	await assert.rejects(ask([user("hi")]), /status 429/);
});

it("fails a request whose Claude Code stops reading, without an error nobody catches", async () => {
	const uncaught: unknown[] = [];
	const hear = (error: unknown) => uncaught.push(error);
	process.on("uncaughtException", hear);
	try {
		const assistant = {
			type: "assistant" as const,
			message: { role: "assistant" as const, content: [{ type: "text", text: "a" }] },
		};
		const frames = [user("one", false), assistant, user("two", false), assistant, user("three")];
		await assert.rejects(ask(frames, { FAKE_CLAUDE_DEAF: "1" }));
		await new Promise((resolve) => setTimeout(resolve, 100));
		assert.deepEqual(uncaught, []);
	} finally {
		process.off("uncaughtException", hear);
	}
});

// Last: it ends this process's provider for good.
it("ends its processes with the plugin's code", async () => {
	await ask([user("hi")]);
	assert.equal(cachedClaudeProcessCount(), 1);
	endProvider();
	assert.equal(cachedClaudeProcessCount(), 0);
	assert.deepEqual(folders(), []);
});
