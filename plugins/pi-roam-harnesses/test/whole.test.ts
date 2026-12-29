// What makes a session on a harness feel whole: its own models and effort, pictures, commands, context, cost, limits, plan
// and mode, and a message in the middle of its turn. Everything against the stand-in (`fake-harness.mjs`).
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { afterEach, it } from "node:test";
import { type SessionId, until, uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { HarnessNow, type Now } from "../engine/now.ts";
import {
	agentOf,
	as,
	engines,
	errorsOf,
	eventually,
	file,
	log,
	mainOf,
	makeSession,
	offered,
	owner,
	prompted,
	restart,
	root,
	said,
	script,
	send,
	stepsOf,
	thisDevice,
	tool,
	viewOf,
} from "./engine-pi.ts";

const SWITCHES = ["FAKE_ACP_STEERS", "FAKE_ACP_LIMITS", "FAKE_ACP_NO_PICTURES", "FAKE_ACP_MODELS"];
afterEach(() => {
	for (const name of SWITCHES) delete process.env[name];
});

type Level = "off" | "low" | "high" | "max";
const on = (model: string, thinking: Level = "off") =>
	({ provider: engines, model: ids.model(model), thinking }) as Parameters<typeof makeSession>[0];

const change = (session: SessionId, model: ReturnType<typeof on>) =>
	as(owner, async (ctx) => {
		const held = await agentOf(session, ctx);
		const conversation = (await until(held.main, (key) => key !== null, within("the main conversation", ctx)))!;
		await withTicks(held, "configure")!.setModel({ conversation, model }, ctx);
	});

/** What the page reads of a session's harness, once `isThere`. */
const now = (session: SessionId, isThere: (now: Now) => boolean) =>
	as(owner, async (ctx) => {
		const { main } = await agentOf(session, ctx);
		const conversation = (await until(main, (key) => key !== null, ctx))!;
		const held = withTicks(await ctx.get(HarnessNow, { session, conversation }), "read")!;
		return until(held.now, isThere, within("what the harness told", ctx));
	});

const harnessRow = async () => (await offered(root)).find(({ provider }) => provider === engines)!.models;
const sets = async () =>
	(await log()).flatMap(({ set }) => (set === undefined || set.startsWith("mode=") ? [] : [set]));
/** The usage of the answers of a session, in order. */
const usages = async (session: SessionId) =>
	(await viewOf(session)).entries.flatMap(({ model }) => {
		const message = model?.[0];
		return message?.role === "assistant" ? [message.usage] : [];
	});

it("lists a harness's own models once it worked, and answers with the one chosen at its effort", async () => {
	assert.deepEqual(
		(await harnessRow()).map(({ model }) => String(model)),
		["antigravity", "claude-code", "codex", "devin", "opencode"],
	);
	const session = await makeSession(on("codex"));
	await send(session, "hello");
	await said(session, "heard: hello");
	await eventually(async () => (await harnessRow()).length === 7);
	const row = async (name: string) => (await harnessRow()).find(({ model }) => String(model) === `codex/${name}`)!;
	assert.equal((await row("big")).name, "Codex, its own agent: BIG");
	// It told the efforts of the model it has alone: none is offered for another.
	assert.deepEqual([(await row("big")).reasoning, (await row("big")).thinkingLevels], [false, ["off"]]);
	assert.deepEqual(await sets(), []);

	await change(session, on("codex/big", "high"));
	await send(session, "with big");
	await said(session, "heard: with big");
	assert.deepEqual(await sets(), ["model=big", "effort=high"]);
	await eventually(async () => (await row("big")).reasoning);
	assert.deepEqual((await row("big")).thinkingLevels, ["low", "medium", "high"]);
	assert.equal((await row("small")).reasoning, false);
	// A level it doesn't have is its nearest, as the picker shows it; a model without efforts gets none.
	await change(session, on("codex/big", "max"));
	await send(session, "again");
	await said(session, "heard: again");
	await change(session, on("codex/small", "low"));
	await send(session, "with small");
	await said(session, "heard: with small");
	// A session at rest sleeps soon in tests, its harness too: then what it has is set anew.
	assert.deepEqual([...new Set(await sets())], ["model=big", "effort=high", "model=small"]);
	assert.deepEqual([(await row("small")).reasoning, (await row("big")).reasoning], [false, true]);
	// Back to what it had by itself, in the same session of the harness all along.
	await change(session, on("codex"));
	await send(session, "by itself");
	await said(session, "heard: by itself");
	assert.deepEqual((await sets()).slice(-2), ["model=default", "effort=medium"]);
	assert.equal((await log()).filter(({ method }) => method === "session/new").length, 1);

	// Known over a restart. Another machine's harness has others: what one told stays, and one it lacks is said in words.
	process.env.FAKE_ACP_MODELS = "small,new";
	await restart();
	assert.equal((await harnessRow()).length, 7);
	await change(session, on("codex/big"));
	await send(session, "hi");
	await eventually(async () => errorsOf(await viewOf(session)).length > 0);
	assert.match(errorsOf(await viewOf(session))[0]!, /Codex doesn't offer the model big here/);
	await eventually(async () => (await harnessRow()).length === 8);
});

/** Writes to the session while it works: it reaches the harness at its next step. */
const steer = (session: SessionId, ...parts: unknown[]) =>
	as(owner, async (ctx) =>
		withTicks(await mainOf(session, ctx), "send")!.submit(
			{ parts: parts as string[], whenBusy: "steer", requestId: uuidv7() },
			ctx,
		),
	);
const methods = async () => (await log()).map(({ method }) => method);
const count = async (method: string) => (await methods()).filter((one) => one === method).length;

/** A session on Codex that works on after a step in which "Also the docs." was written. */
async function steered(): Promise<SessionId> {
	const session = await makeSession(on("codex"));
	await send(session, script([{ tool: tool("Step", "go") }, { hold: file("on") }, { say: " All done." }]));
	await prompted(1);
	await steer(session, "Also the docs.");
	await writeFile(file("go"), "");
	await eventually(async () => (await count("_session/steering")) === 1);
	return session;
}

it("lists all of five hundred models and a thousand of more, and says that another isn't offered", async () => {
	const some = (count: number) => Array.from({ length: count }, (_, at) => `maker/model-${at}`).join(",");
	process.env.FAKE_ACP_MODELS = some(516);
	const session = await makeSession(on("opencode"));
	await send(session, "hello");
	await said(session, "heard: hello");
	await eventually(async () => (await harnessRow()).length === 5 + 516);
	await change(session, on("opencode/maker/model-515", "low"));
	await send(session, "with the last");
	await said(session, "heard: with the last");
	assert.deepEqual(await sets(), ["model=maker/model-515", "effort=low"]);

	process.env.FAKE_ACP_MODELS = some(1_200);
	await restart();
	await send(session, "with more");
	await said(session, "heard: with more");
	await eventually(async () => (await harnessRow()).length === 5 + 1_000);
	await assert.rejects(change(session, on("opencode/maker/model-1100")), /is not offered/);
});

it("puts a message into a turn under way, where the harness takes one", async () => {
	process.env.FAKE_ACP_STEERS = "1";
	const session = await steered();
	await writeFile(file("on"), "");
	await said(session, "steered: Also the docs. All done.");
	assert.equal(await count("session/cancel"), 0, "its turn went on");
	assert.equal(await count("session/prompt"), 1);
	assert.deepEqual(stepsOf(await viewOf(session)), [["Step", "ok", false]]);
	// Told once: the next message brings nothing of it again.
	await send(session, "next");
	await said(session, "heard: next");
	assert.equal((await now(session, ({ harness }) => harness !== "")).steers, "yes");
});

it("neither cuts the turn nor tells it twice when the harness says late that it took a message", async () => {
	process.env.FAKE_ACP_STEERS = "late";
	const session = await steered();
	// Past the time its word is waited for.
	await new Promise((resolve) => setTimeout(resolve, 6_000));
	await writeFile(file("on"), "");
	await said(session, "steered: Also the docs. All done.");
	assert.deepEqual([await count("session/cancel"), await count("session/prompt")], [0, 1]);
	await send(session, "next");
	await said(session, "heard: next");
});

it("gives a message the harness didn't take once its turn is over, and cuts nothing", async () => {
	process.env.FAKE_ACP_STEERS = "refuses";
	const session = await steered();
	await writeFile(file("on"), "");
	await said(session, " All done.heard: Also the docs.");
	assert.deepEqual([await count("session/cancel"), await count("session/prompt")], [0, 2]);
});

it("tells a message the harness didn't take with the next one, when its turn is stopped", async () => {
	process.env.FAKE_ACP_STEERS = "refuses";
	const session = await steered();
	await as(owner, async (ctx) => withTicks(await mainOf(session, ctx), "stop")!.abort(ctx));
	await eventually(async () => (await count("session/cancel")) === 1);
	await send(session, "And the tests.");
	await said(session, "heard: Also the docs.\n\nAnd the tests.");
});

it("says so when the harness never tells whether it took a message, and doesn't send it again", async () => {
	process.env.FAKE_ACP_STEERS = "silent";
	const session = await steered();
	await writeFile(file("on"), "");
	await said(
		session,
		"steered: Also the docs. All done.\n\nCodex didn't say whether it took what you wrote while it worked. If its answer leaves it out, send it again.",
	);
	assert.deepEqual([await count("session/cancel"), await count("session/prompt")], [0, 1]);
});

it("says that a harness takes no message in the middle of a turn", async () => {
	const session = await makeSession(on("antigravity"));
	await send(session, "hello");
	await said(session, "heard: hello");
	assert.equal((await now(session, ({ harness }) => harness === "antigravity")).steers, "no");
});

it("tells its commands, plan, limits and mode, and still after a restart", async () => {
	process.env.FAKE_ACP_LIMITS = JSON.stringify({
		pools: [
			{
				poolId: "plan",
				label: "Plan usage",
				meters: [
					{ meterId: "week", label: "Weekly limit", usedPercent: 12.4 },
					{ meterId: "five", label: "5-hour limit", usedPercent: 81, resetsAt: "2027-01-02T10:00:00Z" },
				],
			},
			{ poolId: "credits", label: "Credits", meters: [{ meterId: "balance", remaining: 5 }] },
		],
	});
	const session = await makeSession(on("claude-code"));
	const commands = [
		{ name: "review", description: "Review the changes" },
		{ name: "compact", description: "Make room" },
	];
	const entries = [
		{ content: "Read it", priority: "medium", status: "completed" },
		{ content: "Fix it", priority: "medium", status: "in_progress" },
	];
	await send(
		session,
		script([
			{ tell: { sessionUpdate: "available_commands_update", availableCommands: commands } },
			{ tell: { sessionUpdate: "plan", entries } },
			{ say: "ok" },
		]),
	);
	await said(session, "ok");
	const expected: Now = {
		harness: "claude-code",
		commands: [{ name: "review", about: "Review the changes" }],
		limits: [
			{ name: "5-hour limit", used: 81, resetsAt: "2027-01-02T10:00:00Z" },
			{ name: "Weekly limit", used: 12, resetsAt: "" },
		],
		plan: [
			{ text: "Read it", state: "done" },
			{ text: "Fix it", state: "doing" },
		],
		mode: "default",
		steers: "no",
		runs: { model: "Default", effort: "medium", speed: "" },
		asked: null,
		why: "",
		permission: { asked: "ask", is: "ask", why: "" },
		waits: "",
	};
	assert.deepEqual(await now(session, ({ limits }) => limits.length > 0), expected);
	await restart();
	assert.deepEqual(await now(session, ({ limits }) => limits.length > 0), expected);
	// A command a person gives comes first in what the harness gets, so it is one.
	await send(session, "/review the cart");
	await said(session, "heard: /review the cart");
});

it("counts its context and its cost as Pi's own figures", async () => {
	const session = await makeSession(on("claude-code"));
	const used = (tokens: number, amount: number) => ({
		tell: { sessionUpdate: "usage_update", used: tokens, size: 200_000, cost: { amount, currency: "USD" } },
	});
	await send(session, script([used(10_000, 0.25), { tool: tool("Step", "go") }, used(12_000, 0.75), { say: "one" }]));
	await eventually(async () => (await usages(session)).length === 1);
	await writeFile(file("go"), "");
	await said(session, "one");
	await send(session, script([used(15_000, 1), { say: "two" }]));
	await said(session, "two");
	// Each answer has the context as it was, and only what it cost itself.
	assert.deepEqual(
		(await usages(session)).map(({ totalTokens, cost }) => [totalTokens, cost.total]),
		[
			[10_000, 0.25],
			[12_000, 0.5],
			[15_000, 0.25],
		],
	);
	// The size it told is the one Pi shows from then on.
	await eventually(async () =>
		(await harnessRow()).some(
			({ model, contextWindow }) => String(model) === "claude-code" && contextWindow === 200_000,
		),
	);
	// After its process went it counts from nothing.
	await restart();
	await send(session, script([used(16_000, 0.1), { say: "three" }]));
	await said(session, "three");
	assert.equal((await usages(session)).at(-1)!.cost.total, 0.1);
});

/** A picture of one point. */
const DOT = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

/** Mentions of files in the session's folder. */
async function mentions() {
	const machine = await thisDevice();
	return (name: string) => ({
		kind: "mention",
		type: "pi.files.file",
		subject: { machine, path: file(name) },
		label: name,
	});
}

it("goes on with its work when a picture it can't take is sent meanwhile", async () => {
	await writeFile(file("dot.png"), Buffer.from(DOT, "base64"));
	const mention = await mentions();
	process.env.FAKE_ACP_NO_PICTURES = "1";
	for (const steers of [undefined, "1"]) {
		if (steers !== undefined) process.env.FAKE_ACP_STEERS = steers;
		const [go, onward] = [`go${steers}`, `on${steers}`];
		const before = await count("session/prompt");
		const session = await makeSession(on("codex"));
		await send(session, script([{ tool: tool("Step", go) }, { hold: file(onward) }, { say: "All done." }]));
		await prompted(before + 1);
		await steer(session, "Look at ", mention("dot.png"));
		await writeFile(file(go), "");
		await new Promise((resolve) => setTimeout(resolve, 1_000));
		await writeFile(file(onward), "");
		await said(
			session,
			"Codex takes no pictures, so it wasn't given that message. Send it again without them.\n\nAll done.",
		);
		assert.deepEqual(errorsOf(await viewOf(session)), []);
		assert.equal(await count("session/cancel"), 0);
		assert.equal(await count("session/prompt"), before + 1);
		// It is over with: the next message is given alone.
		await send(session, "next");
		await said(session, "heard: next");
	}
});

it("gives a harness the pictures and files of a message, and says so where it takes no pictures", async () => {
	await writeFile(file("dot.png"), Buffer.from(DOT, "base64"));
	await writeFile(file("notes.txt"), "Shelf 7");
	const mention = await mentions();
	const ask = (session: SessionId, name: string) =>
		as(owner, async (ctx) =>
			withTicks(await mainOf(session, ctx), "send")!.submit(
				{ parts: ["Look at ", mention(name)] as never, whenBusy: "followUp", requestId: uuidv7() },
				ctx,
			),
		);
	const session = await makeSession(on("codex"));
	await ask(session, "dot.png");
	await prompted(1);
	const first = (await log()).find(({ method }) => method === "session/prompt")!;
	assert.deepEqual(first.pictures, ["image/png"]);
	assert.match(first.text!, /^Look at @dot\.png/);
	await ask(session, "notes.txt");
	await prompted(2);
	const second = (await log()).findLast(({ method }) => method === "session/prompt")!;
	assert.equal(second.pictures, undefined);
	assert.match(second.text!, /Shelf 7/);

	process.env.FAKE_ACP_NO_PICTURES = "1";
	const other = await makeSession(on("opencode"));
	await ask(other, "dot.png");
	await eventually(async () => errorsOf(await viewOf(other)).length > 0);
	assert.deepEqual(errorsOf(await viewOf(other)), [
		"OpenCode takes no pictures. Send your message again without them.",
	]);
});
