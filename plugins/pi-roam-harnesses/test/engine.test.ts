// SPIKE. Harnesses as real sessions and real subagents of Pi: a whole throwaway Pi with real session workers, a scripted
// main agent (the test model) and a stand-in harness (`fake-harness.mjs`) for each of them.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, Request, until, withTicks } from "@earendil-works/pi-roam/v1";
import { callAnswer, ids, testHarness, testModelProvider, within } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, getCurrentTools, type Message } from "@earendil-works/pi-roam/v1/worker";
import { STEP_TOOL } from "../engine/contract.ts";
import {
	agentOf,
	alive,
	as,
	asked,
	builtIn,
	code,
	engines,
	errorsOf,
	eventually,
	file,
	folder,
	home,
	log,
	mainOf,
	makeSession,
	owner,
	plugin,
	prompted,
	quiet,
	reports,
	restart,
	said,
	script,
	send,
	sessionOn,
	spawning,
	stepsOf,
	subagent,
	t,
	tool,
	viewOf,
} from "./engine-pi.ts";

it("runs two harnesses at once as subagents while the main agent works on, and reports each once", async () => {
	const session = await sessionOn([
		spawning([
			{
				name: "reviewer",
				harness: "claude-code",
				task: script([{ tool: tool("Read a.ts", "a") }, { say: "A done" }]),
			},
			{ name: "tester", harness: "codex", task: script([{ tool: tool("Run tests", "b") }, { say: "B done" }]) },
		]),
		callAnswer("bash", { command: "echo busy > main.txt" }),
		"Both started.",
		"Noted.",
	]);
	await send(session, "Go.");
	// The main agent ended its turn; both harnesses are at work in its folder, each its own process.
	await said(session, "Both started.");
	assert.ok(existsSync(file("main.txt")));
	const prompts = async () => (await log()).filter(({ method }) => method === "session/prompt");
	await eventually(async () => (await prompts()).length === 2);
	assert.equal(new Set((await prompts()).map(({ pid }) => pid)).size, 2);
	assert.deepEqual(new Set((await prompts()).map(({ cwd }) => cwd)), new Set([folder]));
	assert.deepEqual(await reports(session), []);

	await writeFile(file("b"), "");
	await eventually(async () => (await reports(session)).length === 1);
	assert.deepEqual(await reports(session), ["tester answered: B done"]);
	await writeFile(file("a"), "");
	await eventually(async () => (await reports(session)).length === 2);
	assert.deepEqual(await reports(session), ["tester answered: B done", "reviewer answered: A done"]);

	// In the subagent's own transcript the harness's call is a call of Pi's, with its output.
	const view = await viewOf(session, await subagent(session, "tester"));
	assert.deepEqual(stepsOf(view), [["Run tests", "ok", false]]);
});

it("goes on over a restart of Pi, and still reports each once", async () => {
	const session = await sessionOn([
		spawning([
			{ name: "one", harness: "opencode", task: script([{ tool: tool("Build", "never") }]) },
			{ name: "two", harness: "antigravity", task: script([{ say: "thinking" }, { hold: file("never") }]) },
		]),
		"Both started.",
		"Noted.",
	]);
	await send(session, "Go.");
	await said(session, "Both started.");
	await eventually(async () => (await log()).filter(({ method }) => method === "session/prompt").length === 2);
	await restart();
	await eventually(async () => (await reports(session)).length === 2);
	assert.deepEqual((await reports(session)).sort(), ["one answered: resumed", "two answered: resumed"]);
	const after = (await log()).slice(-6).map(({ method }) => method);
	assert.deepEqual(after.sort(), [
		"initialize",
		"initialize",
		"session/prompt",
		"session/prompt",
		"session/resume",
		"session/resume",
	]);
	await quiet();
	assert.equal((await reports(session)).length, 2);
});

it("takes a message while it works, in the same harness session", async () => {
	const session = await sessionOn([
		spawning([
			{ name: "worker", harness: "codex", task: script([{ tool: tool("Step", "go") }, { hold: file("never") }]) },
		]),
		"Started.",
		code('return await tools.pi__subagents__tools__send({ to: "worker", message: "Also the docs." });'),
		"Sent.",
		"Noted.",
	]);
	await send(session, "Go.");
	await said(session, "Started.");
	await prompted(1);
	await send(session, "Tell it about the docs.");
	await said(session, "Sent.");
	await writeFile(file("go"), "");
	// Its step ended: the message reaches it there.
	await eventually(async () => (await reports(session)).length === 1);
	assert.deepEqual(await reports(session), ["worker answered: heard: Also the docs."]);
	assert.equal((await log()).filter(({ method }) => method === "session/new").length, 1);
});

it("stops one harness by the main agent, without a report, and leaves the other at work", async () => {
	const session = await sessionOn([
		spawning([
			{ name: "gone", harness: "codex", task: script([{ tool: tool("Long", "never") }]) },
			{ name: "stays", harness: "opencode", task: script([{ tool: tool("Short", "go") }, { say: "B done" }]) },
		]),
		"Started.",
		code('return await tools.pi__subagents__tools__stop({ name: "gone", archive: true });'),
		"Stopped it.",
		"Noted.",
	]);
	await send(session, "Go.");
	await said(session, "Started.");
	await prompted(2);
	await send(session, "Stop the first.");
	await said(session, "Stopped it.");
	await eventually(async () => (await log()).some(({ method }) => method === "session/cancel"));
	await writeFile(file("go"), "");
	await eventually(async () => (await reports(session)).length > 0);
	await quiet();
	assert.deepEqual(await reports(session), ["stays answered: B done"]);
});

it("asks a person, not the agents, and waits for the answer", async () => {
	const session = await sessionOn([
		spawning([{ name: "careful", harness: "claude-code", task: script([{ ask: "rm -rf build" }, { say: "end" }]) }]),
		"Started.",
		"Noted.",
	]);
	await send(session, "Go.");
	const request = await asked();
	assert.deepEqual(await reports(session), []);
	await as(owner, async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: { option: "deny" } }, ctx));
	await eventually(async () => (await reports(session)).length === 1);
	const view = await viewOf(session, await subagent(session, "careful"));
	assert.deepEqual(stepsOf(view), [["Run command", "answered deny", false]]);
});

it("asks again after a restart, never leaving a question nobody hears the answer of", async () => {
	const session = await sessionOn([
		spawning([{ name: "careful", harness: "claude-code", task: script([{ ask: "rm -rf build" }]) }]),
		"Started.",
		"Noted.",
	]);
	await send(session, "Go.");
	const request = await asked();
	await restart();
	await as(owner, async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: { option: "allow" } }, ctx));
	// The harness that asked is gone: its successor goes on, and no old yes reaches it.
	await eventually(async () => (await reports(session)).length === 1);
	assert.deepEqual(await reports(session), ["careful answered: resumed"]);
	const view = await viewOf(session, await subagent(session, "careful"));
	assert.match(stepsOf(view)[0]![1], /Pi restarted/);
});

it("goes on when the plugin is applied again under a turn, and leaves no process behind", async () => {
	const session = await makeSession({ provider: engines, model: ids.model("codex"), thinking: "off" });
	await send(session, script([{ say: "one " }, { hold: file("never") }]));
	await prompted(1);
	const old = (await log())[0]!.pid;
	const edited = join(plugin, "engine/worker.ts");
	const source = await readFile(edited, "utf8");
	await writeFile(edited, source.replaceAll("Pi restarted while", "Pi was started again while"));
	const result = await t.apply(context);
	const hosts = result.steps.flatMap((step) => step.hosts);
	assert.ok(hosts.some((host) => host.kind === "reloaded" && host.report.plugins.changed.length > 0));
	for (const host of hosts) assert.deepEqual(host.kind === "reloaded" ? host.report.failed : host, []);
	await said(session, "resumed");
	await eventually(async () => !alive(old));
});

it("says why a harness ended, once, and works again with the next message", async () => {
	const session = await makeSession({ provider: engines, model: ids.model("codex"), thinking: "off" });
	await send(session, "crash");
	await eventually(async () => errorsOf(await viewOf(session)).length > 0);
	await quiet();
	assert.deepEqual(errorsOf(await viewOf(session)), ["Codex ended (exit 3)."]);
	await send(session, "hello");
	await said(session, "heard: hello");
});

it("tells a harness what was said before it", async () => {
	const provider = await testModelProvider(t, { workspace: home, by: owner, script: ["I am Pi."] }, context);
	const pi = { provider, model: ids.model("faux-1"), thinking: "off" as const };
	const session = await makeSession(pi);
	await send(session, "Who are you?");
	await said(session, "I am Pi.");
	await as(owner, async (ctx) => {
		const held = await agentOf(session, ctx);
		const conversation = (await until(held.main, (key) => key !== null, within("the main conversation", ctx)))!;
		const agent = withTicks(held, "configure")!;
		await agent.setModel({ conversation, model: { ...pi, provider: engines, model: ids.model("codex") } }, ctx);
	});
	await send(session, "And now?");
	await prompted(1);
	const [first] = (await log()).filter(({ method }) => method === "session/prompt");
	assert.match(first!.text!, /Who are you\?/);
	assert.match(first!.text!, /I am Pi\./);
});

it("tells no other model of the harness's steps", async () => {
	const beside = ["environments", "providers"].map((name) => join(builtIn, name));
	const h = await testHarness(t, { plugins: [plugin, ...beside] }, context);
	try {
		let offered: string[] = [];
		h.respond([
			({ messages }: { messages: Message[] }) => {
				offered = getCurrentTools(messages).map(({ name }) => name);
				return fauxAssistantMessage("ok");
			},
		] as never);
		assert.equal((await h.ask("Hi.", context)).status, "done");
		const { durable } = await h.harness(context);
		const { tools } = await (await durable.root(context)).agent(context);
		assert.ok(
			tools.some(({ name }) => name === STEP_TOOL),
			"installed",
		);
		assert.ok(!offered.includes(STEP_TOOL), "not offered");
	} finally {
		await h.close(context);
	}
});

it("refuses a harness for a subagent given only some tools, as it can't be held to them", async () => {
	const session = await sessionOn([
		spawning([{ name: "reader", harness: "codex", task: "hi", tools: [] }]),
		"Started.",
		"Noted.",
	]);
	await send(session, "Go.");
	await eventually(async () => (await reports(session)).length === 1);
	assert.match((await reports(session))[0]!, /^reader failed: .*can't run with a list of tools/);
	assert.deepEqual(await log(), []);
});

it("answers as a session's own model: the same harness session goes on, and Stop ends its turn", async () => {
	const session = await makeSession({ provider: engines, model: ids.model("claude-code"), thinking: "off" });
	await send(session, "hello");
	await said(session, "heard: hello");
	await send(session, "again");
	await said(session, "heard: again");
	assert.equal((await log()).filter(({ method }) => method === "session/new").length, 1);
	await send(session, script([{ tool: tool("Long", "never") }]));
	await eventually(async () => (await log()).filter(({ method }) => method === "session/prompt").length === 3);
	await as(owner, async (ctx) => withTicks(await mainOf(session, ctx), "stop")!.abort(ctx));
	await eventually(async () => (await log()).some(({ method }) => method === "session/cancel"));
	await send(session, "after");
	await said(session, "heard: after");
});
