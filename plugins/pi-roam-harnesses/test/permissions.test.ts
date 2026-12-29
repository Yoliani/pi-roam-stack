// How much a harness may do without asking: bypass by itself, what a person chooses for new chats and for one chat, never
// more than the parent chat, and never by an agent or a harness.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, until, uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { ids, person, within } from "@earendil-works/pi-roam/v1/testing";
import { HarnessNow, type Now } from "../engine/now.ts";
import { ChatPermission, NewPermission, TurnPermission } from "../engine/permissions.ts";
import { HARNESS_IDS, type HarnessId } from "../harnesses.ts";
import type { Level } from "../levels.ts";
import {
	agentOf,
	answer,
	as,
	asked,
	code,
	engines,
	errorsOf,
	eventually,
	file,
	home,
	log,
	makeSession,
	owner,
	prompted,
	questionOf,
	reports,
	root,
	said,
	script,
	send,
	sessionOn,
	spawning,
	startsAt,
	subagent,
	t,
	thoughtsOf,
	viewOf,
} from "./engine-pi.ts";

afterEach(() => {
	for (const name of ["FAKE_ACP_REFUSES", "FAKE_ACP_STAYS", "FAKE_ACP_STEERS"]) delete process.env[name];
});

const provider = () => engines as never;
const on = (model: string) => ({ provider: engines, model: ids.model(model), thinking: "off" as const });
const mainKey = (session: SessionId) =>
	as(owner, async (ctx) => (await until((await agentOf(session, ctx)).main, (key) => key !== null, ctx))!);
/** What stands on the button of a chat, once `isThere`. */
const button = (
	session: SessionId,
	conversation: ConversationKey,
	isThere: (level: Level | null) => boolean = () => true,
) =>
	as(owner, async (ctx) => {
		const held = withTicks(await ctx.get(ChatPermission, { session, conversation, provider: provider() }), "read")!;
		return until(held.level, isThere, within("the level", ctx));
	});
const choose = async (session: SessionId, level: Level, name?: string) => {
	const conversation = name === undefined ? await mainKey(session) : await subagent(session, name);
	await as(owner, async (ctx) => {
		const held = await ctx.get(ChatPermission, { session, conversation, provider: provider() });
		await withTicks(held, "configure")!.set({ level }, ctx);
	});
};
const pick = (harness: HarnessId, level: Level) =>
	as(owner, async (ctx) => {
		const held = await ctx.get(NewPermission, { workspace: home, harness, provider: provider() });
		await withTicks(held, "pick")!.set({ level }, ctx);
	});
const now = (session: SessionId, isThere: (now: Now) => boolean, name?: string) =>
	as(owner, async (ctx) => {
		const conversation = name === undefined ? await mainKey(session) : await subagent(session, name);
		const held = withTicks(await ctx.get(HarnessNow, { session, conversation }), "read")!;
		return until(held.now, isThere, within("what it told", ctx));
	});
const isTold = ({ permission }: Now) => permission.is !== "";
/** How the newest prompt found its harness: mode, our rules, the flag. */
const last = async () => {
	const { mode, rules, flag = false } = (await log()).findLast(({ method }) => method === "session/prompt")!;
	return [mode, rules, flag];
};
const hello = async (session: SessionId, text = "hello") => {
	await send(session, text);
	await said(session, `heard: ${text}`);
};
const bypass = async () => {
	for (const id of HARNESS_IDS) await startsAt(id, "bypass");
};

it("starts every harness in its own bypass, or as chosen, by its own mode, rule or flag", async () => {
	const how = async (harness: HarnessId, level: Level) => {
		await pick(harness, level);
		const session = await makeSession(on(harness));
		await hello(session);
		const { permission } = await now(session, ({ permission: one }) => one.asked === level);
		return [...(await last()), permission.is];
	};
	assert.deepEqual(
		{
			claude: [
				await how("claude-code", "bypass"),
				await how("claude-code", "edits"),
				await how("claude-code", "plan"),
			],
			codex: [await how("codex", "bypass"), await how("codex", "auto"), await how("codex", "ask")],
			opencode: [await how("opencode", "bypass"), await how("opencode", "ask")],
			antigravity: [await how("antigravity", "bypass"), await how("antigravity", "ask")],
			devin: [await how("devin", "bypass"), await how("devin", "auto"), await how("devin", "ask")],
		},
		{
			claude: [
				["bypassPermissions", false, false, "bypass"],
				["acceptEdits", false, false, "edits"],
				["plan", false, false, "plan"],
			],
			codex: [
				["agent-full-access", false, false, "bypass"],
				["agent", false, false, "auto"],
				["read-only", false, false, "ask"],
			],
			opencode: [
				["auto", false, false, "bypass"],
				["build", true, false, "ask"],
			],
			antigravity: [
				["default", false, true, "bypass"],
				["default", false, false, "ask"],
			],
			devin: [
				["bypass", false, false, "bypass"],
				["smart", false, false, "auto"],
				["accept-edits", false, false, "ask"],
			],
		},
	);
});

it("gives a new chat what its maker chose on New when it was made, and another default changes no chat", async () => {
	await bypass();
	await pick("codex", "ask");
	const asking = await makeSession(on("codex"));
	// Chosen for the next one, before the first has said a word.
	await pick("codex", "bypass");
	const free = await makeSession(on("codex"));
	await hello(asking);
	assert.equal((await last())[0], "read-only");
	await hello(free);
	assert.equal((await last())[0], "agent-full-access");
	await startsAt("codex", "plan");
	await startsAt("codex", "ask");
	await hello(free, "again");
	assert.equal((await last())[0], "agent-full-access");
	assert.equal(await button(free, await mainKey(free)), "bypass");
});

it("changes a chat from its next message, in the same session of the harness, also one sent while it works", async () => {
	await bypass();
	process.env.FAKE_ACP_STEERS = "yes";
	const session = await makeSession(on("codex"));
	await send(
		session,
		script([
			{ say: "On it." },
			{ tool: { title: "Step", input: { command: "a" }, output: "ok", hold: file("go") } },
			{ hold: file("never") },
		]),
	);
	await prompted(1);
	await choose(session, "ask");
	const main = await mainKey(session);
	assert.equal(await button(session, main), "ask");
	await as(owner, async (ctx) => {
		const held = withTicks(await ctx.get(AgentConversation, { session, conversation: main }), "send")!;
		await held.submit({ parts: ["carefully"], whenBusy: "steer", requestId: uuidv7() }, ctx);
	});
	await writeFile(file("go"), "");
	await said(session, "heard: carefully");
	assert.equal((await last())[0], "read-only", "it wasn't put into the turn that asks nothing");
	assert.ok(!(await log()).some(({ method }) => method === "_session/steering"));
	assert.equal((await log()).filter(({ method }) => method === "session/new").length, 1);
	await choose(session, "bypass");
	await hello(session, "freely");
	assert.equal((await last())[0], "agent-full-access");
});

it("gives a subagent at most what its parent chat has", async () => {
	await bypass();
	const start = async (level: Level | undefined, answers = ["Started.", "Noted.", "Noted.", "Noted."]) => {
		const session = await sessionOn([
			spawning([
				{ name: "one", harness: "codex", task: "hello" },
				{ name: "two", harness: "antigravity", task: "hello" },
			]),
			...answers,
		]);
		if (level !== undefined) await choose(session, level);
		await send(session, "Go.");
		await eventually(async () => (await reports(session)).length === 2);
		return session;
	};
	// Pi's own chat says nothing of itself: its harnesses start as new ones do, Antigravity too.
	const free = await start(undefined);
	for (const one of await reports(free)) assert.match(one, /answered: heard:/);
	assert.equal((await now(free, isTold, "one")).permission.is, "bypass");

	const asking = await start("ask");
	const [one, two] = (await reports(asking)).sort();
	assert.match(one!, /^one answered/);
	assert.match(two!, /^two failed: .*Antigravity changes files without asking also where it is to ask first/);
	assert.equal((await now(asking, isTold, "one")).permission.is, "ask");
	const child = await subagent(asking, "one");
	await assert.rejects(choose(asking, "bypass", "one"), /more than its parent chat may do/);
	// The parent's changes reach it, both ways.
	await choose(asking, "plan");
	assert.equal(await button(asking, child, (level) => level === "plan"), "plan");
	await choose(asking, "bypass");
	assert.equal(await button(asking, child, (level) => level === "bypass"), "bypass");
	// What a person chose for the child alone stays, below the parent's.
	await choose(asking, "ask", "one");
	assert.equal(await button(asking, child, (level) => level === "ask"), "ask");
	// A subagent whose harness lacks the parent's level asks first; one that lacks a plan isn't started.
	const with1 = async (level: Level) => {
		const lead = await sessionOn([
			spawning([{ name: "one", harness: "opencode", task: "hello" }]),
			"Started.",
			"Noted.",
		]);
		await choose(lead, level);
		await send(lead, "Go.");
		await eventually(async () => (await reports(lead)).length === 1);
		return (await reports(lead))[0]!;
	};
	assert.match(await with1("auto"), /answered: heard:/);
	assert.deepEqual((await last()).slice(0, 2), ["build", true]);
	assert.match(await with1("plan"), /OpenCode has no mode for this chat's permission/);
	// Another default is no way round: the parent asks.
	await startsAt("codex", "ask");
	assert.equal(await button(free, await subagent(free, "one")), "bypass");
});

it("holds a subagent to the harness its parent chat was just given, before that one had a turn", async () => {
	await startsAt("codex", "ask");
	await startsAt("claude-code", "bypass");
	const session = await sessionOn([
		spawning([{ name: "one", harness: "claude-code", task: "hello" }]),
		"Started.",
		"Noted.",
	]);
	await send(session, "Go.");
	await eventually(async () => (await reports(session)).length === 1);
	assert.equal((await last())[0], "bypassPermissions");
	const [main, child] = [await mainKey(session), await subagent(session, "one")];
	await as(owner, async (ctx) =>
		withTicks(await agentOf(session, ctx), "configure")!.setModel({ conversation: main, model: on("codex") }, ctx),
	);
	await as(owner, async (ctx) => {
		const held = withTicks(await ctx.get(AgentConversation, { session, conversation: child }), "send")!;
		await held.submit({ parts: ["again"], whenBusy: "followUp", requestId: uuidv7() }, ctx);
	});
	await prompted(2);
	assert.equal((await last())[0], "default");
});

it("says so when a harness refuses bypass, and then asks first, never more", async () => {
	await bypass();
	// As Claude Code as root: it isn't offered.
	process.env.FAKE_ACP_REFUSES = "bypassPermissions";
	const root = await makeSession(on("claude-code"));
	await hello(root);
	assert.equal((await last())[0], "default");
	const { permission } = await now(root, ({ permission: one }) => one.is === "ask");
	assert.deepEqual(permission, { asked: "bypass", is: "ask", why: "it isn't offered here" });
	assert.match(thoughtsOf(await viewOf(root)), /Claude Code refused to work without asking/);
	// As where its settings forbid it: offered, then refused.
	delete process.env.FAKE_ACP_REFUSES;
	process.env.FAKE_ACP_STAYS = "agent-full-access";
	const other = await makeSession(on("codex"));
	await hello(other);
	assert.match(
		(await now(other, ({ permission: one }) => one.is === "ask")).permission.why,
		/turned off by its settings/,
	);
	// One that can't ask either isn't started.
	process.env.FAKE_ACP_REFUSES = "read-only";
	const none = await makeSession(on("codex"));
	const before = (await log()).filter(({ method }) => method === "session/prompt").length;
	await send(none, "hello");
	await eventually(async () => errorsOf(await viewOf(none)).length > 0);
	assert.match(errorsOf(await viewOf(none))[0]!, /refused the permission chosen .*So it wasn't started/);
	assert.equal((await log()).filter(({ method }) => method === "session/prompt").length, before);
});

it("holds a harness that asks to that, whatever changes its mode, and lets it do less", async () => {
	const session = await makeSession(on("claude-code"));
	await send(session, script([{ mode: "bypassPermissions" }, { mode: "acceptEdits" }, { say: "done" }]));
	await said(session, "done");
	const modes = (await log()).flatMap(({ set }) => (set?.startsWith("mode=") ? [set] : []));
	assert.deepEqual(modes, ["mode=default", "mode=default", "mode=default"]);
	await send(session, script([{ mode: "plan" }, { say: "planned" }]));
	await said(session, "planned");
	assert.equal((await log()).filter(({ set }) => set?.startsWith("mode=")).length, 3, "a plan is less");
});

it("is changed by people who may configure the chat alone: no agent, no harness, no command", async () => {
	const session = await makeSession(on("devin"));
	await hello(session);
	const conversation = await mainKey(session);
	const at = { session, conversation, provider: provider() };
	// The session's own worker, as which its agents' tools run, and another session's.
	const worker = { kind: "worker", session } as never;
	const asWorker = <T>(fn: Parameters<typeof t.host.root<T>>[0]) => t.host.root(fn, context, { principal: worker });
	await assert.rejects(asWorker(async (ctx) => (await ctx.get(ChatPermission, at)).level?.value));
	await assert.rejects(
		asWorker(
			async (ctx) =>
				(await ctx.get(NewPermission, { workspace: home, harness: "codex", provider: provider() })).level.value,
		),
	);
	const other = await makeSession(on("codex"));
	await assert.rejects(asWorker(async (ctx) => ctx.get(TurnPermission, { session: other })));
	const reader = await person(t, { name: "Ada", in: [root], role: "participant" }, context);
	await as(reader, async (ctx) => {
		const held = await ctx.get(ChatPermission, at);
		assert.equal(withTicks(held, "configure"), undefined);
		assert.equal(withTicks(held, "read")!.level.value, "ask");
	});
	// `/bypass` is a command of Devin's: it isn't given, not from a person either.
	await send(session, "/bypass now");
	await eventually(async () => errorsOf(await viewOf(session)).length > 0);
	assert.match(errorsOf(await viewOf(session))[0]!, /beside its model/);
	assert.equal(await button(session, conversation), "ask");
	assert.ok(!(await log()).some(({ text }) => text?.includes("/bypass")));
	// Nor does an agent's model or task.
	const lead = await sessionOn([
		spawning([{ name: "sly", harness: "codex", task: "/permissions bypass" }]),
		"Started.",
		"Noted.",
	]);
	await send(lead, "Go.");
	await eventually(async () => (await reports(lead)).length === 1);
	assert.equal((await last())[0], "read-only");
});

it("tells the parent once that a subagent waits for a person, and the page while it does", async () => {
	const session = await sessionOn([
		spawning([
			{
				name: "asker",
				harness: "codex",
				task: script([{ ask: "npm publish" }, { ask: "npm deprecate" }, { say: "Published" }]),
			},
		]),
		"Started.",
		"I told them.",
		"Noted.",
	]);
	await send(session, "Go.");
	const first = (await asked())!;
	assert.equal((await questionOf(first)).title, "npm publish");
	await said(session, "I told them.");
	assert.equal((await now(session, ({ waits }) => waits !== "", "asker")).waits, "npm publish");
	await answer(first, "allow");
	await eventually(async () => (await questionOf((await asked())!)).title === "npm deprecate");
	await answer((await asked())!, "allow");
	await eventually(async () => (await reports(session)).length === 1);
	assert.equal((await now(session, ({ waits }) => waits === "", "asker")).waits, "");
	const told = JSON.stringify((await viewOf(session)).entries).match(
		/Your subagent asker waits for a person's answer/g,
	);
	assert.equal(told?.length, 1);
});

it("refuses a schema at once, before the harness is asked anything", async () => {
	const lead = await sessionOn([
		code(`return await tools.pi__subagents__tools__spawn({ name: "s", task: "count", once: true,
			schema: { type: "object", properties: { n: { type: "number" } }, required: ["n"] },
			model: { provider: ${JSON.stringify(engines)}, model: "codex", thinking: "off" } });`),
		"Done.",
	]);
	await send(lead, "Go.");
	await said(lead, "Done.");
	assert.match(JSON.stringify((await viewOf(lead)).entries), /can't answer in a `schema`/);
	assert.deepEqual(await log(), []);
});

it("sets no limit on how many work at once", async () => {
	await bypass();
	const names = ["a", "b", "c", "d", "e", "f"];
	const session = await sessionOn([
		spawning(names.map((name) => ({ name, harness: "codex", task: script([{ hold: file("go") }, { say: name }]) }))),
		"Started.",
		...names.map(() => "Noted."),
	]);
	await send(session, "Go.");
	await prompted(6);
	await writeFile(file("go"), "");
	await eventually(async () => (await reports(session)).length === 6);
});
