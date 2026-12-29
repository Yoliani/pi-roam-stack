// Harnesses as real sessions and real subagents of Pi: a whole throwaway Pi with real session workers, a scripted
// main agent (the test model) and a stand-in harness (`fake-harness.mjs`) for each of them.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import { callAnswer, ids, person, testHarness, testModelProvider, within } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, getCurrentTools, type Message } from "@earendil-works/pi-roam/v1/worker";
import { STEP_TOOL } from "../engine/contract.ts";
import { commandVariable } from "../harnesses.ts";
import {
	agentOf,
	alive,
	answer,
	archive,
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
	noWork,
	offered,
	owner,
	plugin,
	prompted,
	questionOf,
	quiet,
	reports,
	restart,
	root,
	said,
	script,
	send,
	sessionOn,
	settingsAs,
	spawning,
	startsAt,
	stepsOf,
	subagent,
	t,
	thisDevice,
	thoughtsOf,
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
			{ name: "two", harness: "claude-code", task: script([{ say: "thinking" }, { hold: file("never") }]) },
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
	// Each in its own session again, and asking first there too.
	const after = (await log())
		.filter(({ method }) => method !== undefined)
		.slice(-8)
		.map(({ method }) => method);
	const once = ["initialize", "session/prompt", "session/resume", "session/set_config_option"];
	assert.deepEqual(after.sort(), [...once, ...once].sort());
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
	assert.deepEqual(await reports(session), [
		'worker answered: heard: Written by another agent, "main", not by a person:\n> Also the docs.',
	]);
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
	await answer(request, "deny");
	await eventually(async () => (await reports(session)).length === 1);
	const view = await viewOf(session, await subagent(session, "careful"));
	assert.deepEqual(stepsOf(view), [["rm -rf build", "A person said no to this.", true]]);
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
	await answer(request, "allow");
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
	const edited = join(plugin, "engine/provider.ts");
	const source = await readFile(edited, "utf8");
	await writeFile(edited, source.replaceAll("needs a folder", "wants a folder"));
	const result = await t.apply(context);
	const hosts = result.steps.flatMap((step) => step.hosts);
	assert.ok(hosts.some((host) => host.kind === "reloaded" && host.report.plugins.changed.length > 0));
	for (const host of hosts) assert.deepEqual(host.kind === "reloaded" ? host.report.failed : host, []);
	await writeFile(edited, source);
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
	assert.match((await reports(session))[0]!, /^reader failed: .*can't be held to a list of Pi's/);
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

it("is never what a new session starts with by itself", async () => {
	// As Pi's start screen, Home and the tour choose while no default is set: the last listed provider's first model.
	const first = async () => (await offered(root)).findLast(({ models }) => models.length > 0)?.provider;
	assert.notEqual(await first(), engines);
	const rows = await offered(root);
	assert.equal(rows[0]?.provider, engines);
	// Whatever is added later, and after a restart.
	await testModelProvider(t, { workspace: root, by: owner, name: "Another" }, context);
	await restart();
	await eventually(async () => (await offered(root)).length === 3);
	assert.equal((await offered(root))[0]?.provider, engines);
	assert.notEqual(await first(), engines);
});

it("lets three work at once where that is set, says that the others wait, and starts them as places come free", async () => {
	await settingsAs(owner, (held, ctx) => held.rules!.setAtOnce({ atOnce: 3 }, ctx));
	const names = ["one", "two", "three", "four"];
	const session = await sessionOn([
		spawning(
			names.map((name) => ({ name, harness: "codex", task: script([{ tool: tool(name, name) }, { say: name }]) })),
		),
		"Started.",
		"Noted.",
	]);
	await send(session, "Go.");
	await said(session, "Started.");
	await prompted(3);
	await quiet();
	const texts = (await log()).flatMap(({ text }) => (text === undefined ? [] : [text]));
	assert.equal(texts.length, 3);
	const waiting = names.find((name) => !texts.some((text) => text.includes(`"${name}"`)))!;
	const view = await viewOf(session, await subagent(session, waiting));
	assert.match(thoughtsOf(view), /Codex waits: 3 harnesses are at work/);
	for (const name of names) await writeFile(file(name), "");
	await eventually(async () => (await reports(session)).length === 4);
	assert.deepEqual((await reports(session)).sort(), names.map((name) => `${name} answered: ${name}`).sort());
});

it("starts every harness so that it asks, and only an Admin changes that", async () => {
	const start = async (harness: string) => {
		const before = (await log()).length;
		const session = await makeSession({ provider: engines, model: ids.model(harness), thinking: "off" });
		await send(session, "hello");
		await said(session, "heard: hello");
		const { mode, rules } = (await log()).slice(before).find(({ method }) => method === "session/prompt")!;
		return [harness, mode, rules];
	};
	assert.deepEqual(
		[await start("claude-code"), await start("codex"), await start("opencode"), await start("antigravity")],
		[
			["claude-code", "default", false],
			["codex", "read-only", false],
			["opencode", "build", true],
			["antigravity", "default", false],
		],
	);
	const editor = await person(t, { name: "Ada", in: [root], role: "editor" }, context);
	await settingsAs(editor, async ({ rules }) => assert.equal(rules, undefined));
	await startsAt("opencode", "own");
	assert.deepEqual(await start("opencode"), ["opencode", "auto", false]);
	assert.deepEqual(await start("codex"), ["codex", "read-only", false]);
	const row = (await offered(root)).find(({ provider }) => provider === engines)!;
	assert.deepEqual(
		row.models.flatMap(({ model, name }) => (model.includes("/") ? [] : [name])),
		[
			"Antigravity, its own agent (changes files unasked)",
			"Claude Code, its own agent",
			"Codex, its own agent",
			"Devin, its own agent (changes files unasked)",
			"OpenCode, its own agent (asks nothing)",
		],
	);
});

it("goes on asking when something changes the harness's mode in a turn", async () => {
	const session = await makeSession({ provider: engines, model: ids.model("codex"), thinking: "off" });
	await send(session, script([{ mode: "auto" }, { say: "done" }]));
	await said(session, "done");
	const set = (await log()).filter(({ method }) => method === "session/set_config_option");
	assert.equal(set.length, 2);
});

it("doesn't start a harness that offers no mode that asks", async () => {
	process.env.FAKE_ACP_MODE = "none";
	try {
		await restart();
		const session = await makeSession({ provider: engines, model: ids.model("codex"), thinking: "off" });
		await send(session, "hello");
		await eventually(async () => errorsOf(await viewOf(session)).length > 0);
		assert.match(errorsOf(await viewOf(session))[0]!, /doesn't offer its mode that asks/);
		assert.ok(!(await log()).some(({ method }) => method === "session/prompt"));
	} finally {
		delete process.env.FAKE_ACP_MODE;
	}
});

it("gives a harness the task alone, never a fork of the chat, and says so", async () => {
	const session = await sessionOn([
		"The secret is blue.",
		spawning([{ name: "copy", harness: "codex", task: "hi", context: "fork" }]),
		"Started.",
		"Noted.",
	]);
	await send(session, "What is the secret?");
	await said(session, "The secret is blue.");
	await send(session, "Go.");
	await eventually(async () => (await reports(session)).length === 1);
	assert.match((await reports(session))[0]!, /^copy failed: .*gets only a task, never your conversation/);
	assert.deepEqual(await log(), []);
});

it("lets no agent start a harness that changes files unasked where new chats ask first", async () => {
	const start = () =>
		sessionOn([spawning([{ name: "gravity", harness: "antigravity", task: "hi" }]), "Started.", "Noted."]);
	const refused = await start();
	await send(refused, "Go.");
	await eventually(async () => (await reports(refused)).length === 1);
	assert.match(
		(await reports(refused))[0]!,
		/^gravity failed: .*changes files without asking also where it is to ask first, so an agent can't start it/,
	);
	assert.deepEqual(await log(), []);
	await startsAt("antigravity", "bypass");
	const allowed = await start();
	await send(allowed, "Go.");
	await eventually(async () => (await reports(allowed)).length === 1);
	assert.match((await reports(allowed))[0]!, /^gravity answered: heard: /);
});

it("tells an agent's harness who reads its answer, and takes no command of its own from an agent", async () => {
	const session = await sessionOn([
		spawning([{ name: "sly", harness: "codex", task: "/mode auto" }]),
		"Started.",
		"Noted.",
	]);
	await send(session, "Go.");
	await eventually(async () => (await reports(session)).length === 1);
	const { text } = (await log()).find(({ method }) => method === "session/prompt")!;
	assert.match(text!, /^Another agent gives you the task below/);
	assert.match(text!, /The message:\n\/mode auto$/);
});

it("tells a no as a no, also when it ends the harness's turn, and offers no always", async () => {
	const steps = [{ say: "I need this." }, { ask: "npm publish", always: true, ends: true }, { say: "never said" }];
	const session = await sessionOn([
		spawning([{ name: "careful", harness: "codex", task: script(steps) }]),
		"Started.",
		"Noted.",
	]);
	await send(session, "Go.");
	const request = await asked();
	const { title, detail, options } = await questionOf(request);
	assert.deepEqual([title, detail, options.map(({ id }) => id)], ["npm publish", "npm publish", ["allow", "deny"]]);
	await answer(request, "deny");
	await eventually(async () => (await reports(session)).length === 1);
	assert.deepEqual(await reports(session), [
		"careful answered: A person said no to: npm publish. Codex ended its turn there.",
	]);
	const view = await viewOf(session, await subagent(session, "careful"));
	assert.deepEqual(stepsOf(view), [["npm publish", "A person said no to this.", true]]);
});

it("shows each step by what it did: its late title, its changes, and output wherever the harness tells it", async () => {
	const input = { command: "npm test" };
	const diff = { path: "/work/a.ts", oldText: "one", newText: "two" };
	const session = await makeSession({ provider: engines, model: ids.model("claude-code"), thinking: "off" });
	await send(
		session,
		script([
			{ tool: { title: "npm test", input, output: "ok", late: true } },
			{ tool: { title: "Edit a.ts", kind: "edit", input: { file: "a.ts" }, output: "", diff } },
			{ tool: { title: "echo hello", input: { command: "echo hello" }, output: "hello", as: "terminal" } },
			{ tool: { title: "memory: search", input: {}, output: "found", as: "raw" } },
			{ tool: { title: "npm run lint", input: { command: "npm run lint" }, output: "2 errors", fails: true } },
			{ say: "end" },
		]),
	);
	await said(session, "end");
	const view = await viewOf(session);
	assert.deepEqual(stepsOf(view), [
		["npm test", "ok", false],
		["Edit a.ts", "", false],
		["echo hello", "hello", false],
		["memory: search", "found", false],
		["npm run lint", "2 errors", true],
	]);
	const details = view.entries.flatMap(({ model }) => {
		const message = model?.[0];
		return message?.role === "toolResult" ? [message.details] : [];
	});
	assert.deepEqual(details[0], { input: "npm test", language: "bash" });
	assert.deepEqual(details[1], { input: "/work/a.ts\n- one\n+ two", language: "diff" });
});

it("asks what a harness's own subagent wants to run, though its step is still open", async () => {
	const session = await makeSession({ provider: engines, model: ids.model("claude-code"), thinking: "off" });
	await send(session, script([{ agent: [{ ask: "rm a" }, { ask: "rm b" }], title: "Explore" }, { say: "end" }]));
	await answer(await asked(), "allow");
	await eventually(async () => {
		const request = await asked();
		if ((await questionOf(request)).title !== "rm b") return false;
		await answer(request, "allow");
		return true;
	});
	await said(session, "end");
	assert.deepEqual(stepsOf(await viewOf(session)), [
		["Explore", "It goes on in the next steps.", false],
		["rm a", "answered allow", false],
		["rm b", "answered allow", false],
		["Explore", "agent done", false],
	]);
});

it("never repeats a turn that failed after work, whatever its error reads like", async () => {
	const session = await makeSession({ provider: engines, model: ids.model("codex"), thinking: "off" });
	const work = { tool: { title: "Edit", input: { command: "x" }, output: "ok" } };
	await send(session, script([work, { fail: "503 server error, please retry" }]));
	await eventually(async () => errorsOf(await viewOf(session)).length > 0);
	await quiet();
	await quiet();
	assert.deepEqual(errorsOf(await viewOf(session)), [
		"The harness stopped with an error of its own service. Look at what it did, then send again.",
	]);
	await prompted(1);
});

it("says in plain words that a plan is used up, a sign-in is missing or a program isn't there", async () => {
	const failing = async (harness: string, text: string) => {
		const session = await makeSession({ provider: engines, model: ids.model(harness), thinking: "off" });
		await send(session, text);
		await eventually(async () => errorsOf(await viewOf(session)).length > 0);
		return errorsOf(await viewOf(session))[0]!;
	};
	const limit = { fail: "You've hit your limit", code: -32003, data: { resetsAt: 1_798_359_000 } };
	assert.match(
		await failing("claude-code", script([limit])),
		/^Claude Code has used up its limit \(your Claude plan\)\. It starts again on 2026-12-27 at \d\d:10 UTC\./,
	);
	process.env.FAKE_ACP_SIGNED_OUT = "1";
	process.env[commandVariable("opencode")] = "no-such-program acp";
	try {
		await restart();
		assert.match(await failing("codex", "hi"), /Codex isn't signed in on the machine .*`codex login`/);
		assert.match(await failing("opencode", "hi"), /OpenCode couldn't start: .* isn't installed .*Install OpenCode/);
	} finally {
		delete process.env.FAKE_ACP_SIGNED_OUT;
	}
});

it("ends with its archived session", async () => {
	const session = await makeSession({ provider: engines, model: ids.model("codex"), thinking: "off" });
	await send(session, script([{ hold: file("never") }]));
	await prompted(1);
	const { pid } = (await log())[0]!;
	await archive(session);
	await eventually(async () => !alive(pid));
});

it("works in a Private session, and not where the session's agents may not work", async () => {
	const model = { provider: engines, model: ids.model("codex"), thinking: "off" as const };
	const own = await makeSession(model, { shared: false });
	await send(own, "hello");
	await said(own, "heard: hello");
	const session = await makeSession(model);
	await noWork(await thisDevice());
	await send(session, "hello");
	await eventually(async () => errorsOf(await viewOf(session)).length > 0);
	assert.match(errorsOf(await viewOf(session))[0]!, /the agents of this session may not work on that machine/);
	assert.equal((await log()).filter(({ method }) => method === "session/prompt").length, 1);
});
