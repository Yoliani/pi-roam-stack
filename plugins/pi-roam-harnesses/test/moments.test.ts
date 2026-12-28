// A session on a harness through what happens to any session: Stop at each moment, a long turn, archive and restore, its
// name, its unread mark, search, and `@` of a harness as a model. Everything against the stand-in.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { afterEach, it } from "node:test";
import { type SessionId, until, uuidv7, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import { SessionSearch } from "@earendil-works/pi-roam/v1/search";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";
import {
	agentOf,
	alive,
	answers,
	archive,
	as,
	asked,
	asServer,
	engines,
	errorsOf,
	eventually,
	file,
	home,
	log,
	mainOf,
	makeSession,
	owner,
	prompted,
	quiet,
	reports,
	said,
	script,
	send,
	sessionOn,
	settingsAs,
	spawning,
	stepsOf,
	subagent,
	tool,
	viewOf,
} from "./engine-pi.ts";

afterEach(() => {
	delete process.env.FAKE_ACP_SLOW;
});

const codex = () => ({ provider: engines, model: ids.model("codex"), thinking: "off" as const });
const stop = (session: SessionId) =>
	as(owner, async (ctx) => withTicks(await mainOf(session, ctx), "stop")!.abort(ctx));
const isIdle = (session: SessionId) =>
	as(owner, async (ctx) => {
		const { conversations } = await agentOf(session, ctx);
		return until(conversations!, ({ rows }) => rows.every(({ run }) => run.kind !== "busy"), within("rest", ctx));
	});
const factsOf = (session: SessionId) =>
	asServer(async (ctx) => (await (await ctx.get(Things, {})).factsOf({ rows: [session] }, ctx))[0]);
/** Every entry of a session's main conversation, whole. */
const storedIn = (session: SessionId) =>
	as(owner, async (ctx) => {
		const read = withTicks(await mainOf(session, ctx), "read")!;
		const all: EntryRecord[] = [];
		for (;;) {
			const last = all.at(-1);
			const page = await read.entries({ limit: 100, order: "ascending", ...(last && { minEntry: last.id }) }, ctx);
			const items = (page.items as EntryRecord[]).filter(({ id }) => last === undefined || id > last.id);
			if (items.length === 0) return all;
			all.push(...items);
		}
	});
const processes = async () => [...new Set((await log()).map(({ pid }) => pid))];

it("stops while it starts, thinks, works or asks, and answers the next message each time", async () => {
	// While it starts: its process goes, and nothing was asked of it.
	process.env.FAKE_ACP_SLOW = file("slow");
	const starting = await makeSession(codex());
	await send(starting, "hello");
	await eventually(async () => (await log()).some(({ method }) => method === "session/new"));
	const [first] = await processes();
	await stop(starting);
	await isIdle(starting);
	await eventually(async () => !alive(first!));
	assert.ok(!(await log()).some(({ method }) => method === "session/prompt"));
	await writeFile(file("slow"), "");
	await send(starting, "again");
	await eventually(
		async () =>
			answers(await viewOf(starting))
				.at(-1)
				?.startsWith("heard:") === true,
	);

	const session = await makeSession(codex());
	const moments = [
		[{ hold: file("never") }],
		[{ say: "Half a sent" }, { hold: file("never") }],
		[{ tool: tool("Step", "never") }],
		[{ ask: "rm -rf build" }],
	];
	for (const [at, steps] of moments.entries()) {
		const before = (await log()).filter(({ method }) => method === "session/prompt").length;
		await send(session, script(steps));
		await prompted(before + 1);
		if (at === 3) await asked();
		else await quiet();
		await stop(session);
		await isIdle(session);
		await send(session, `after ${at}`);
		await said(session, `heard: after ${at}`);
	}
	assert.deepEqual(errorsOf(await viewOf(session)), []);
	assert.deepEqual(
		stepsOf(await viewOf(session)).map(([title, , failed]) => [title, failed]),
		[
			["Step", true],
			["rm -rf build", true],
		],
	);
});

it("stops one that waits for its place, without starting it", async () => {
	await settingsAs(owner, (held, ctx) => held.rules!.setAtOnce({ atOnce: 1 }, ctx));
	const session = await sessionOn([
		spawning([
			{ name: "first", harness: "codex", task: script([{ hold: file("go") }, { say: "First done" }]) },
			{ name: "second", harness: "claude-code", task: script([{ hold: file("go") }, { say: "Second done" }]) },
		]),
		"Both started.",
		"Noted.",
	]);
	await send(session, "Go.");
	await prompted(1);
	await quiet();
	const [works] = (await log()).filter(({ method }) => method === "session/prompt");
	const waiting = works!.text!.includes("First done") ? "second" : "first";
	const conversation = await subagent(session, waiting);
	await as(owner, async (ctx) => withTicks(await mainOf(session, ctx, conversation), "stop")!.abort(ctx));
	await writeFile(file("go"), "");
	await eventually(async () => (await reports(session)).some((one) => one.includes(" done")));
	await quiet();
	assert.equal((await log()).filter(({ method }) => method === "session/prompt").length, 1);
});

it("keeps a turn of three hundred steps whole", async () => {
	const session = await makeSession(codex());
	const steps = Array.from({ length: 300 }, (_, at) => ({
		tool: { title: `Step ${at}`, input: { command: `step ${at}` }, output: `did ${at}` },
	}));
	await send(session, script([...steps, { say: "Three hundred done." }]));
	await said(session, "Three hundred done.");
	const seen = stepsOf({ entries: await storedIn(session) } as never);
	assert.equal(seen.length, 300);
	assert.ok(seen.every(([title, output, failed]) => !failed && output === title.replace("Step", "did")));
	assert.equal((await log()).filter(({ method }) => method === "session/prompt").length, 1);
});

it("comes back from the archive in the same session of the harness", async () => {
	const session = await makeSession(codex());
	await send(session, "one");
	await said(session, "heard: one");
	await archive(session);
	await eventually(async () => (await processes()).every((pid) => !alive(pid)));
	await as(owner, async (ctx) =>
		(await ctx.get(Workspace, { workspace: home })).archiveWorkspace!({ workspace: session, archived: false }, ctx),
	);
	await send(session, "two");
	await said(session, "heard: two");
	assert.equal((await log()).filter(({ method }) => method === "session/new").length, 1);
	assert.equal((await log()).filter(({ method }) => method === "session/resume").length, 1);
});

it("is named by its first message, unread once it answered, and found by its words", async () => {
	const session = await makeSession(codex(), { nameFromFirstMessage: true } as never);
	assert.equal((await factsOf(session))?.summary, null);
	await send(session, "Count the marmalade jars");
	await said(session, "heard: Count the marmalade jars");
	await isIdle(session);
	// What the unread mark goes by.
	await eventually(async () => Number((await factsOf(session))?.summary?.["answeredAt" as never] ?? 0) > 0);
	const name = await as(owner, async (ctx) => {
		const { children } = await ctx.get(Workspace, { workspace: home });
		const { rows } = await until(
			children,
			(list) => list.rows.some((row) => row.workspace === session && row.name !== "Work"),
			within("its name", ctx),
		);
		return rows.find((row) => row.workspace === session)!.name;
	});
	assert.match(name, /marmalade/);
	await eventually(async () => {
		const hits = await as(owner, async (ctx) =>
			(await ctx.get(SessionSearch, {})).search({ query: "marmalade", limit: 10 }, ctx),
		);
		return ["user", "assistant"].every((role) => hits.some((hit) => hit.session === session && hit.role === role));
	});
});

it("tells an agent which harness an @ means", async () => {
	// What an @ stands for shows in no view of people: read as another harness is given it.
	const session = await makeSession({ ...codex(), model: ids.model("claude-code") });
	const mention = { kind: "mention", type: "pi.providers.model", label: "Codex, its own agent" };
	const subject = { provider: engines, model: "codex" };
	await as(owner, async (ctx) =>
		withTicks(await mainOf(session, ctx), "send")!.submit(
			{ parts: ["Ask ", { ...mention, subject }] as never, whenBusy: "followUp", requestId: uuidv7() },
			ctx,
		),
	);
	await prompted(1);
	const { text } = (await log()).find(({ method }) => method === "session/prompt")!;
	assert.match(text!, /^Ask @Codex, its own agent/);
	assert.match(text!, new RegExp(engines));
	assert.doesNotMatch(text!, /available="false"/);
});
