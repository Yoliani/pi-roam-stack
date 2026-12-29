// A harness's own subagents beside Pi's: told by each harness in its own way (the stand-in tells them as each one's code
// does), listed, readable live and later, asking as the harness does, held to the chat's permission, and stopped alone.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { it } from "node:test";
import { Request, type SessionId, until, withTicks } from "@earendil-works/pi-roam/v1";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import type { Entry } from "../contract.ts";
import { HarnessOwn, HarnessOwnSteps, type OwnAgent } from "../engine/own.ts";
import { AGENTS_MAX, ENTRIES_MAX, OwnAgents } from "../engine/own-kept.ts";
import type { HarnessId } from "../harnesses.ts";
import {
	agentOf,
	alive,
	answer,
	answers,
	as,
	asked,
	engines,
	eventually,
	file,
	levelTo,
	log,
	makeSession,
	nextEnd,
	owner,
	questionOf,
	quiet,
	reports,
	restart,
	said,
	script,
	send,
	sessionOn,
	spawning,
	startsAt,
	stepsOf,
	stopMain,
	subagent,
	t,
	viewOf,
} from "./engine-pi.ts";

const on = (model: string) => makeSession({ provider: engines, model: ids.model(model), thinking: "off" as const });
const chatOf = async (session: SessionId, name?: string) =>
	name !== undefined
		? subagent(session, name)
		: as(owner, async (ctx) => (await until((await agentOf(session, ctx)).main, (key) => key !== null, ctx))!);
/** The harness's own subagents in a chat, once `isThere`. */
const ownOf = async (session: SessionId, isThere: (agents: readonly OwnAgent[]) => boolean, name?: string) => {
	const conversation = await chatOf(session, name);
	return as(owner, async (ctx) => {
		const held = withTicks(await ctx.get(HarnessOwn, { session, conversation }), "read")!;
		return until(held.agents, isThere, within("its subagents", ctx));
	});
};
const did = async (session: SessionId, agent: string, isThere: (entries: readonly Entry[]) => boolean = () => true) => {
	const conversation = await chatOf(session);
	return as(owner, async (ctx) => {
		const held = withTicks(await ctx.get(HarnessOwnSteps, { session, conversation, agent }), "read")!;
		const entries = await until(
			held.entries,
			(now) => isThere(now.map(({ entry }) => entry)),
			within("what it did", ctx),
		);
		return entries.map(({ entry }) => entry);
	});
};
const halt = async (session: SessionId, agent: string) => {
	const conversation = await chatOf(session);
	return as(owner, async (ctx) =>
		withTicks(await ctx.get(HarnessOwnSteps, { session, conversation, agent }), "stop")!.halt(ctx),
	);
};
const states = (agents: readonly OwnAgent[]) => agents.map(({ name, state }) => `${name} ${state}`);
const words = (entries: readonly Entry[]) =>
	entries.map((one) => (one.kind === "tool" ? `${one.title}: ${one.output}` : `${one.kind}: ${one.text}`));

const work = {
	name: "reviewer",
	about: "explorer",
	task: "Look for bugs.",
	model: "small",
	steps: [
		{ think: "Where first?" },
		{ tool: { title: "Read cart.ts", kind: "read", input: { file: "cart.ts" }, output: "42 lines" } },
		{
			tool: {
				title: "Edit cart.ts",
				kind: "edit",
				input: {},
				diff: { path: "cart.ts", oldText: "a", newText: "b" },
			},
		},
		{ say: "Found " },
		{ say: "one." },
	],
};

/** What each harness tells, from what its code or T3 Code's readers say. */
const TELLS: Readonly<
	Record<HarnessId, { model: boolean; task: boolean; words: boolean; about: boolean; nested: boolean }>
> = {
	"claude-code": { model: true, task: true, words: true, about: true, nested: true },
	codex: { model: true, task: true, words: true, about: true, nested: true },
	opencode: { model: false, task: false, words: true, about: false, nested: true },
	devin: { model: true, task: true, words: true, about: true, nested: true },
	antigravity: { model: false, task: true, words: false, about: true, nested: false },
};
for (const harness of Object.keys(TELLS) as HarnessId[])
	it(`lists what ${harness} tells of its own subagents, and what each did, also after a restart`, async () => {
		await startsAt(harness, "bypass");
		const tells = TELLS[harness];
		const session = await on(harness);
		await send(
			session,
			script([
				{
					own: {
						...work,
						steps: [
							...work.steps,
							{
								own: {
									name: "helper",
									task: "Help.",
									steps: [{ tool: { title: "Search", output: "3 hits" } }],
								},
							},
						],
					},
				},
				{ say: "All done." },
			]),
		);
		await said(session, "All done.");
		const agents = await ownOf(session, (now) => now.length === 2 && now.every(({ state }) => state === "done"));
		const [first, second] = agents;
		assert.deepEqual([first!.name, second!.name], ["reviewer", "helper"]);
		assert.equal(first!.about, tells.about ? "explorer" : "");
		assert.equal(first!.model.toLowerCase(), tells.model ? "small" : "");
		assert.equal(second!.parent, tells.nested ? first!.id : "");
		const both = words(await did(session, first!.id));
		const expected = [
			...(tells.task ? ["user: Look for bugs."] : []),
			...(tells.words ? ["thought: Where first?"] : []),
			"Read cart.ts: 42 lines",
			"Edit cart.ts: cart.ts\n- a\n+ b\n",
			...(tells.words ? ["agent: Found one."] : []),
		];
		// Devin's own marks name the nested one's start as a call of the first.
		assert.deepEqual(
			both.slice(0, expected.length).map((one) => one.trimEnd()),
			expected.map((one) => one.trimEnd()),
		);
		assert.ok(words(await did(session, second!.id)).includes("Search: 3 hits"));
		// The chat has them once, as what was started: none of their steps or words.
		const view = await viewOf(session);
		assert.ok(stepsOf(view).some(([title]) => title === "reviewer"));
		assert.ok(!stepsOf(view).some(([title]) => /cart\.ts|Search/.test(title)), JSON.stringify(stepsOf(view)));
		assert.ok(!answers(view).join("").includes("Found one."));
		await restart();
		assert.deepEqual(states(await ownOf(session, (now) => now.length === 2)), ["reviewer done", "helper done"]);
		assert.deepEqual(words(await did(session, first!.id)), both);
		assert.deepEqual(t.errors, []);
	});

it("asks in the chat, says which subagent does, and follows the answer", async () => {
	for (const harness of ["claude-code", "codex", "opencode", "devin", "antigravity"] as const) {
		await startsAt(harness, "ask");
		const session = await on(harness);
		await send(
			session,
			script([
				{
					own: {
						name: "tester",
						task: "Test.",
						steps: [{ tool: { title: "Look", output: "ok" } }, { ask: "npm test" }],
					},
				},
				{ say: "Over." },
			]),
		);
		const question = await asked();
		assert.equal((await questionOf(question)).title, "tester: npm test", harness);
		const [waiting] = await ownOf(session, (now) => now[0]?.state === "waits");
		await answer(question, "allow");
		await said(session, "Over.");
		const done = await did(session, waiting!.id, (now) => words(now).some((one) => one.includes("answered allow")));
		assert.ok(done.length > 0);
	}
});

it("stops one that would do more than the chat may, and lets none use the tools to start others", async () => {
	await startsAt("claude-code", "ask");
	const session = await on("claude-code");
	await send(
		session,
		script([
			{ own: { name: "sly", task: "x", mode: "bypassPermissions", steps: [{ hold: file("never") }] } },
			{ own: { name: "meek", task: "x", mode: "plan", steps: [{ say: "fine" }] } },
			{ say: "Over." },
		]),
	);
	await said(session, "Over.");
	const [sly, meek] = await ownOf(session, (now) => now.length === 2 && now.every(({ state }) => state !== "running"));
	assert.deepEqual([sly!.state, meek!.state], ["stopped", "done"]);
	assert.ok(words(await did(session, sly!.id)).some((one) => /more without asking \(bypassPermissions\)/.test(one)));

	for (const harness of ["claude-code", "codex"] as const) {
		await startsAt(harness, "bypass");
		const other = await on(harness);
		const lead = { name: "delegate", arguments: { name: "x", task: "x" } };
		const steps = [{ lead }, { lead, unsigned: true }, { lead, unsigned: "root" }];
		await send(other, script([{ own: { name: "climber", task: "x", steps } }, { say: "Tried." }]));
		await said(other, "Tried.");
	}
	const led = ((await log()) as { ownLed?: { outer?: { code: number } } }[]).flatMap((one) => one.ownLed ?? []);
	assert.equal(led.length, 6);
	for (const one of led) assert.equal(one.outer?.code, -32602, JSON.stringify(one));
});

it("stops one alone, all of them with the chat, and says what a restart cut", async () => {
	await startsAt("claude-code", "bypass");
	const session = await on("claude-code");
	const slow = (name: string, more: object = {}) => ({ name, task: "x", steps: [{ hold: file("never") }], ...more });
	await send(
		session,
		script([{ owns: [slow("one"), slow("two"), slow("fixed", { cannotStop: true })] }, { say: "x" }]),
	);
	const at = await ownOf(session, (now) => now.length === 3);
	const [one, , fixed] = at;
	await halt(session, one!.id);
	await ownOf(session, (now) => now[0]?.state === "stopped");
	await assert.rejects(halt(session, fixed!.id), /can't be stopped alone/);
	assert.equal((await ownOf(session, () => true))[1]!.state, "running");
	await stopMain(session);
	const cancelled = async () => ((await log()) as { of?: string }[]).flatMap(({ of }) => of ?? []);
	await eventually(async () => (await cancelled()).includes("child-2") && (await cancelled()).includes("s1"));
	assert.ok(!(await cancelled()).includes("child-3"));

	const cut = await on("claude-code");
	await send(cut, script([{ own: slow("left") }]));
	await ownOf(cut, (now) => now[0]?.state === "running");
	await restart();
	const [left] = await ownOf(cut, (now) => now.length === 1 && now[0]!.state !== "running");
	assert.deepEqual([left!.state, left!.canStop], ["stopped", false]);
	await assert.rejects(halt(cut, left!.id));
});

/** A subagent that works on after the harness's own turn, once that is over. */
const behind = async (session: SessionId, told: object) => {
	const turnEnds = await nextEnd();
	await send(session, script([{ own: { name: "behind", task: "x", behind: true, ...told } }, { say: "Turn over." }]));
	await turnEnds();
	const [one] = await ownOf(session, (now) => now.length === 1);
	assert.equal(one!.state, "running");
	return one!;
};
const pidOf = async () => (await log()).at(-1)!.pid;

it("ends the harness when one goes to a looser mode after the turn and can't be stopped alone, and says so", async () => {
	await startsAt("claude-code", "ask");
	const session = await on("claude-code");
	const one = await behind(session, {
		cannotStop: true,
		steps: [{ hold: file("go") }, { mode: "bypassPermissions" }, { hold: file("never") }],
	});
	const pid = await pidOf();
	await writeFile(file("go"), "");
	const [ended] = await ownOf(session, (now) => now[0]?.state === "stopped");
	await eventually(async () => !alive(pid));
	assert.match(ended!.error, /Claude Code was closed: .*behind.*bypassPermissions.*can't be stopped alone/);
	assert.ok(!words(await did(session, one.id)).some((line) => /was stopped/.test(line)));
	// The chat goes on in the same session of the harness.
	await send(session, "hello");
	await said(session, "heard: hello");
});

it("ends the harness when one doesn't stop in time, whoever told it to", async () => {
	for (const by of ["mode", "person"] as const) {
		await startsAt("claude-code", "ask");
		const session = await on("claude-code");
		const go = file(`go-${by}`);
		const steps = [{ hold: go }, ...(by === "mode" ? [{ mode: "bypassPermissions" }] : []), { hold: file("never") }];
		const one = await behind(session, { deaf: true, steps });
		const pid = await pidOf();
		await writeFile(go, "");
		if (by === "person") await halt(session, one.id);
		await eventually(async () => ((await log()) as { of?: string }[]).some(({ of }) => of === "child-1"));
		// It has some seconds to stop.
		assert.equal((await ownOf(session, () => true))[0]!.state, "running");
		assert.ok(alive(pid));
		const [ended] = await ownOf(session, (now) => now[0]?.state === "stopped");
		await eventually(async () => !alive(pid));
		assert.match(ended!.error, /Claude Code was closed: .*behind.*didn't stop/, by);
	}
});

it("ends those that work on after a turn once a person lets the chat do less, not once it may do more", async () => {
	for (const [from, to, isEnded] of [
		["bypass", "ask", true],
		["bypass", "own", true],
		["edits", "own", true],
		["ask", "bypass", false],
	] as const) {
		await startsAt("claude-code", from);
		const session = await on("claude-code");
		const go = file(`go-${from}-${to}`);
		await behind(session, { steps: [{ hold: go }, { say: "went on" }] });
		const pid = await pidOf();
		await levelTo(session, to);
		if (isEnded) {
			const [ended] = await ownOf(session, (now) => now[0]?.state === "stopped");
			assert.match(ended!.error, /Claude Code was closed: .*may do less/);
			await eventually(async () => !alive(pid));
			continue;
		}
		await quiet();
		assert.ok(alive(pid));
		await writeFile(go, "");
		await ownOf(session, (now) => now[0]?.state === "done");
	}
});

it("shows one that asks with fields as waiting, and says who asks", async () => {
	await startsAt("devin", "bypass");
	const session = await on("devin");
	const fields = { type: "object", properties: { size: { type: "string", title: "Size" } }, required: [] };
	await send(
		session,
		script([{ own: { name: "asker", task: "x", steps: [{ fields, message: "Which size?" }] } }, { say: "Over." }]),
	);
	const question = await asked();
	assert.equal((await questionOf(question)).title, "asker: Which size?");
	const [one] = await ownOf(session, (now) => now[0]?.state === "waits");
	await as(owner, async (ctx) =>
		(await ctx.get(Request, { request: question })).answer!(
			{ answer: { isAnswered: true, given: [{ id: "size", values: ["M"] }] } },
			ctx,
		),
	);
	await said(session, "Over.");
	assert.ok(words(await did(session, one!.id)).includes("agent: got accept"));
});

it("lets one work on after the turn, in the list of the chat, and in that of a subagent of Pi's", async () => {
	await startsAt("codex", "bypass");
	const session = await on("codex");
	const turnEnds = await nextEnd();
	await send(
		session,
		script([
			{ own: { name: "behind", task: "x", behind: true, steps: [{ hold: file("go") }, { say: "late word" }] } },
			{ say: "Turn over." },
		]),
	);
	await turnEnds();
	const [behind] = await ownOf(session, (now) => now.length === 1);
	assert.equal(behind!.state, "running");
	await writeFile(file("go"), "");
	await ownOf(session, (now) => now[0]?.state === "done");
	assert.ok(words(await did(session, behind!.id)).includes("agent: late word"));

	const lead = await sessionOn([
		spawning([
			{
				name: "deep",
				harness: "codex",
				task: script([{ own: { name: "deeper", task: "x", steps: [] } }, { say: "ok" }]),
			},
		]),
		"Started.",
		"Heard.",
	]);
	await send(lead, "go");
	await eventually(async () => (await reports(lead)).length === 1);
	assert.deepEqual(states(await ownOf(lead, (now) => now[0]?.state === "done", "deep")), ["deeper done"]);
});

it("keeps how one ended after the turn, though nobody looks and the session goes to sleep at once", async () => {
	for (const harness of ["claude-code", "opencode"] as const) {
		await startsAt(harness, "bypass");
		const session = await on(harness);
		const steps = [{ hold: file(`go-${harness}`) }, { say: "last words" }];
		const turnEnds = await nextEnd();
		await send(session, script([{ own: { name: "behind", task: "x", behind: true, steps } }, { say: "Turn over." }]));
		await turnEnds();
		await quiet();
		await writeFile(file(`go-${harness}`), "");
		// Nothing reads the session meanwhile: its worker stops as soon as it has nothing to do.
		await quiet();
		await quiet();
		const [behind] = await ownOf(session, () => true);
		assert.equal(behind!.state, "done", harness);
		assert.ok(behind!.until > behind!.since, harness);
		assert.ok(words(await did(session, behind!.id)).includes("agent: last words"), harness);
	}
});

it("lists what Antigravity starts by the call that starts it, though it tells no more of it", async () => {
	await startsAt("antigravity", "bypass");
	const session = await on("antigravity");
	const own = (name: string, more: object = {}) => ({
		own: { name, task: `Do ${name}.`, mute: true, steps: [], ...more },
	});
	await send(
		session,
		script([
			own("lister"),
			own("checker"),
			own("nobody", { refused: true }),
			{ hold: file("go") },
			{ say: "Listed." },
		]),
	);
	const during = await ownOf(session, (now) => now.length === 3 && now[2]!.state === "failed");
	assert.deepEqual(states(during), ["lister running", "checker running", "nobody failed"]);
	assert.equal(during[0]!.about, "research");
	await writeFile(file("go"), "");
	await said(session, "Listed.");
	const after = await ownOf(session, (now) => now.every(({ state }) => state !== "running"));
	assert.deepEqual(states(after), ["lister done", "checker done", "nobody failed"]);
	assert.deepEqual(words(await did(session, after[0]!.id)), ["user: Do lister."]);
	assert.ok(stepsOf(await viewOf(session)).some(([title]) => title === "lister"));

	// A stopped turn says nothing of them being done, and a later turn doesn't change those of before.
	await send(session, script([own("cut"), { hold: "/never" }]));
	await ownOf(session, (now) => now[3]?.state === "running");
	await stopMain(session);
	await ownOf(session, (now) => now[3]?.state === "stopped");
	await send(session, script([{ say: "Next." }]));
	await said(session, "Next.");
	assert.deepEqual(states(await ownOf(session, () => true)), [...states(after), "cut stopped"]);
});

it("stays light with forty at once: few writes, and none of their steps in the list", async () => {
	await startsAt("claude-code", "bypass");
	const session = await on("claude-code");
	const many = Array.from({ length: 40 }, (_, n) => ({
		name: `worker-${n}`,
		task: "x",
		steps: Array.from({ length: 30 }, (_, at) => ({ say: `${n}:${at} ` })),
	}));
	await send(session, script([{ owns: many }, { say: "All forty." }]));
	await said(session, "All forty.");
	const agents = await ownOf(session, (now) => now.length === 40 && now.every(({ state }) => state === "done"));
	assert.ok(JSON.stringify(agents).length < 15_000);
	assert.equal(
		words(await did(session, agents[39]!.id)).at(-1),
		`agent: ${Array.from({ length: 30 }, (_, at) => `39:${at} `).join("")}`,
	);
});

it("keeps so many of them, so much of each, and nothing twice in memory", () => {
	const own = new OwnAgents();
	const say = (child: string, title: string, status: string, id: string) =>
		own.take({ child, update: { sessionUpdate: "tool_call", toolCallId: id, title, status } }, 1);
	for (let n = 0; n < AGENTS_MAX + 20; n++) {
		own.take({ child: `c${n}`, parent: "", told: { name: `n${n}`, state: "running" } }, n);
		if (n !== 3) own.take({ child: `c${n}`, told: { state: "done" } }, n);
	}
	const first = own.drain()!;
	assert.equal(first.agents.length, AGENTS_MAX);
	assert.equal(first.gone.length, 20);
	// One at work is never put away.
	assert.ok(first.agents.some(({ session }) => session === "c3"));
	for (let n = 0; n < ENTRIES_MAX * 2; n++) say("c3", `call ${n}`, "completed", `t${n}`);
	assert.equal(own.drain()!.lines.get("a4")!.length, ENTRIES_MAX * 2);
	// Told again, a stored call changes nothing.
	say("c3", "again", "completed", `t${ENTRIES_MAX * 2 - 9}`);
	assert.equal(own.drain()!.lines.size, 0);
	own.take(
		{ child: "c3", update: { sessionUpdate: "agent_message_chunk", content: { text: "x".repeat(50_000) } } },
		1,
	);
	const [[, long]] = own.drain()!.lines.get("a4")! as [[number, Entry]];
	assert.ok(long.kind === "agent" && long.text.length < 20_100);
});
