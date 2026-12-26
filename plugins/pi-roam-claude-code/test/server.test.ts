// The Claude Code provider on the server: its one thing is made in Pi at the plugin's start; its catalog reads the
// `claude` CLI (a fake one here, by `PI_CLAUDE_CODE_COMMAND`) for the status, the account's models and their pi-ai
// definitions; without a usable CLI it is signed out and the agent's `authorize` is refused.

import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal, until } from "@earendil-works/pi-roam/v1";
import type { ModelId } from "@earendil-works/pi-roam/v1/providers";
import { thingIdFor } from "@earendil-works/pi-roam/v1/server";
import { ids, type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { discoverClaudeModels } from "../claude-code/claude-cli.ts";
import { ClaudeCodeProvider } from "../contract.ts";
import { claudeCodePlugin } from "../plugin.ts";
import providerServer, { ClaudeCodeCatalog } from "../server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
/** The key the plugin's one thing is kept under (see `server.ts`). */
const KEY = "claude-code";
/** The ids of the two models the fake CLI lists. */
const MODEL_IDS = ["claude-sonnet-5", "claude-haiku-4-5-20251001", "claude-opus-5-5"];

/** A fake `claude`: `auth status` answers the login (`FAKE_CLAUDE_STATUS=out`: logged out); the model probe answers
// `FAKE_CLAUDE_MODELS` (two models by default), or fails with `FAKE_CLAUDE_DISCOVERY=fail`. */
const FAKE_CLAUDE = `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args[0] === "auth" && args[1] === "status") {
	const { existsSync } = require("node:fs");
	const flag = (name) => existsSync(__dirname + "/" + name);
	if (flag("broken")) {
		process.stderr.write("the fake status breaks");
		process.exit(1);
	}
	const loggedIn = process.env.FAKE_CLAUDE_STATUS !== "out" || flag("signed-in");
	process.stdout.write(JSON.stringify(loggedIn ? { loggedIn: true, subscriptionType: "max", authMethod: "oauth" } : { loggedIn: false }) + "\\n");
	process.exit(0);
}
let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
	buffer += chunk;
	const lines = buffer.split("\\n");
	buffer = lines.pop();
	for (const line of lines) {
		if (!line.trim()) continue;
		let event;
		try { event = JSON.parse(line); } catch { continue; }
		if (event.type !== "control_request") continue;
		if (process.env.FAKE_CLAUDE_DISCOVERY === "fail") {
			process.stderr.write("the fake Claude Code fails discovery");
			process.exit(1);
		}
		const models = [
			{ value: "sonnet", resolvedModel: "claude-sonnet-5", displayName: "Sonnet", description: "Sonnet 5 · Efficient for routine tasks", supportsEffort: true, supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"], supportsAdaptiveThinking: true },
			{ value: "haiku", resolvedModel: "claude-haiku-4-5-20251001", displayName: "Haiku", description: "Haiku 4.5 · Fastest for quick answers" },
			{ value: "opus[1m]", resolvedModel: "claude-opus-5-5[1m]", displayName: "Opus (1M context)", description: "Opus 5.5 · For complex work and everyday tasks", supportsEffort: true, supportedEffortLevels: ["low", "medium", "high", "xhigh", "max"], supportsAdaptiveThinking: true },
		];
		if (process.env.FAKE_CLAUDE_TWICE) models.push({ ...models[2], value: "opus", resolvedModel: "claude-opus-5-5", displayName: "Opus" });
		process.stdout.write(JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: event.request_id, response: { models } } }) + "\\n");
	}
});
process.stdin.on("end", () => process.exit(0));
`;

let k: KindServer<typeof ClaudeCodeProvider>;
let dir: string;
let command: string;
let savedCommand: string | undefined;

/** Starts the plugin's server facet and the things plugin with the fake CLI as `PI_CLAUDE_CODE_COMMAND`. */
async function start(): Promise<void> {
	process.env.PI_CLAUDE_CODE_COMMAND = command;
	k = await kindServer(
		{ name: claudeCodePlugin.name, root: ROOT, server: providerServer },
		ClaudeCodeProvider,
		context,
	);
}

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "claude-code-test-"));
	command = join(dir, "claude");
	await writeFile(command, FAKE_CLAUDE, "utf8");
	await chmod(command, 0o755);
	savedCommand = process.env.PI_CLAUDE_CODE_COMMAND;
});

afterEach(async () => {
	await k?.close();
	if (savedCommand === undefined) delete process.env.PI_CLAUDE_CODE_COMMAND;
	else process.env.PI_CLAUDE_CODE_COMMAND = savedCommand;
	delete process.env.FAKE_CLAUDE_STATUS;
	delete process.env.FAKE_CLAUDE_DISCOVERY;
	delete process.env.FAKE_CLAUDE_TWICE;
	await rm(dir, { recursive: true, force: true });
});

it("makes one provider in Pi and lists the models Claude Code discovers, with their definitions", async () => {
	await start();
	const ann = await k.person("Ann");
	const thing = thingIdFor(k.pi, ClaudeCodeProvider, KEY);
	await k.holding(ann, k.pi, thing, async (ref, ctx) => {
		const info = await until(
			ref.info,
			(i) => i.status === "signedIn" && i.catalog.kind === "listed",
			within("the provider's info", ctx),
		);
		assert.equal(info.providerType, "claude-code");
		assert.equal(info.providerName, "Claude Code");
		assert.equal(info.method, "oauth");
		const watch = await ref.models.watch(ctx);
		const models = watch.value.rows.map(({ model }) => model as string);
		await watch.stop();
		assert.deepEqual(models.toSorted(), MODEL_IDS.toSorted());
		assert.equal(ref.modelsRefreshedAt.value.kind, "refreshed");
	});
	// Each model's pi-ai definition, as the kind's catalog answers it (the `ModelDefinitions` entry reads it): the
	// context window and output-token limit come from Pi's built-in Anthropic catalog (or the `[1m]` suffix), not from
	// Claude Code's description prose.
	const definitionOf = (id: string) =>
		k.host.root(async (ctx) => {
			const catalog = await ctx.get(ClaudeCodeCatalog, {});
			return catalog.definition({ model: id as ModelId }, ctx);
		}, context);
	type Limits = { id: string; api: string; provider: string; contextWindow: number; maxTokens: number };
	const sonnet = (await definitionOf("claude-sonnet-5")) as unknown as Limits;
	assert.equal(sonnet.id, "claude-sonnet-5");
	assert.equal(sonnet.api, "claude-code-stream-json");
	assert.equal(sonnet.provider, "claude-code");
	assert.equal(sonnet.contextWindow, 1_000_000);
	assert.equal(sonnet.maxTokens, 128_000);
	const haiku = (await definitionOf("claude-haiku-4-5-20251001")) as unknown as Limits;
	assert.equal(haiku.contextWindow, 200_000);
	assert.equal(haiku.maxTokens, 64_000);
	const opus = (await definitionOf("claude-opus-5-5")) as unknown as Limits;
	assert.equal(opus.contextWindow, 1_000_000);
	assert.equal(opus.maxTokens, 128_000);
});

it("is signed out without Claude Code: no models, a failed catalog, and the session agent's authorize refused", async () => {
	command = join(dir, "no-such-claude");
	await start();
	const thing = thingIdFor(k.pi, ClaudeCodeProvider, KEY);
	const session = ids.session("s1");
	const workspace = await k.workspace(session);
	const agent: PiRoamPrincipal = { kind: "worker", session };
	await k.holding(agent, workspace, thing, async (ref, ctx) => {
		const info = await until(
			ref.info,
			(i) => i.status === "signInAgain" && i.catalog.kind === "failed",
			within("the provider's info", ctx),
		);
		assert.equal(info.catalog.kind, "failed");
		if (info.catalog.kind === "failed") assert.equal(info.catalog.message.key, "notInstalled");
		const watch = await ref.models.watch(ctx);
		assert.deepEqual(watch.value.rows, []);
		await watch.stop();
		assert.equal(ref.modelsRefreshedAt.value.kind, "none");
		assert.ok(ref.authorize !== undefined, "the agent holds Use");
		await assert.rejects(ref.authorize({}, ctx));
	});
});

it("is logged out when Claude Code reports it, and lists no models", async () => {
	process.env.FAKE_CLAUDE_STATUS = "out";
	await start();
	const ann = await k.person("Ann");
	const thing = thingIdFor(k.pi, ClaudeCodeProvider, KEY);
	await k.holding(ann, k.pi, thing, async (ref, ctx) => {
		const info = await until(ref.info, (i) => i.catalog.kind === "failed", within("the provider's info", ctx));
		assert.equal(info.status, "signInAgain");
		if (info.catalog.kind === "failed") assert.equal(info.catalog.message.key, "notLoggedIn");
		const watch = await ref.models.watch(ctx);
		assert.deepEqual(watch.value.rows, []);
		await watch.stop();
	});
});

const modelIds = async (
	ref: { models: { watch(ctx: never): Promise<{ value: { rows: readonly { model: string }[] }; stop(): unknown }> } },
	ctx: unknown,
) => {
	const watch = await ref.models.watch(ctx as never);
	const ids = watch.value.rows.map(({ model }) => model);
	await watch.stop();
	return ids.toSorted();
};

it("keeps its models, still signed in, when Claude Code's status can't be read for a moment", async () => {
	await start();
	const ann = await k.person("Ann");
	await k.holding(ann, k.pi, thingIdFor(k.pi, ClaudeCodeProvider, KEY), async (ref, ctx) => {
		await until(ref.info, (i) => i.status === "signedIn", within("the provider's info", ctx));
		await writeFile(join(dir, "broken"), "");
		await assert.rejects(
			k.host.root(async (root) => (await root.get(ClaudeCodeCatalog, {})).refresh({}, root), context),
			/the fake status breaks/,
		);
		await until(ref.info, (i) => i.catalog.kind === "failed", within("the failed read", ctx));
		assert.equal(ref.info.value.status, "signedIn");
		assert.deepEqual(await modelIds(ref as never, ctx), MODEL_IDS.toSorted());
	});
});

it("notices a login made meanwhile at the next request, without a Refresh", async () => {
	process.env.FAKE_CLAUDE_STATUS = "out";
	await start();
	const session = ids.session("s1");
	const workspace = await k.workspace(session);
	const agent: PiRoamPrincipal = { kind: "worker", session };
	await k.holding(agent, workspace, thingIdFor(k.pi, ClaudeCodeProvider, KEY), async (ref, ctx) => {
		await until(ref.info, (i) => i.catalog.kind === "failed", within("the provider's info", ctx));
		await assert.rejects(ref.authorize!({}, ctx), /notLoggedIn/);
		await writeFile(join(dir, "signed-in"), "");
		assert.equal((await ref.authorize!({}, ctx)).source, "Claude Code CLI");
		await until(ref.info, (i) => i.status === "signedIn", within("the provider's info", ctx));
	});
});

it("lists a model offered with and without 1M context as two", async () => {
	process.env.FAKE_CLAUDE_TWICE = "1";
	await start();
	const ann = await k.person("Ann");
	await k.holding(ann, k.pi, thingIdFor(k.pi, ClaudeCodeProvider, KEY), async (ref, ctx) => {
		await until(ref.info, (i) => i.status === "signedIn", within("the provider's info", ctx));
		assert.deepEqual(await modelIds(ref as never, ctx), [...MODEL_IDS, "claude-opus-5-5[1m]"].toSorted());
	});
});

it("fails a model read whose program can't start, without an error nobody catches", async () => {
	const uncaught: unknown[] = [];
	const hear = (error: unknown) => uncaught.push(error);
	process.on("uncaughtException", hear);
	try {
		await writeFile(command, "#!/no/such/interpreter\n");
		await assert.rejects(discoverClaudeModels({ PATH: "", PI_CLAUDE_CODE_COMMAND: command }), /ENOENT/);
		await new Promise((resolve) => setTimeout(resolve, 100));
		assert.deepEqual(uncaught, []);
	} finally {
		process.off("uncaughtException", hear);
	}
	k = undefined as never;
});
