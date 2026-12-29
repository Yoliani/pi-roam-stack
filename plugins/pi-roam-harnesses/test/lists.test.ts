// The harnesses' models, efforts and speeds in a whole Pi before any of them worked: listed by the stand-in
// (`fake-list.mjs`), chosen for a session and for subagents, and read back from the harness.
import assert from "node:assert/strict";
import { readFile, rm, writeFile } from "node:fs/promises";
import { afterEach, it } from "node:test";
import { type SessionId, until, withTicks } from "@earendil-works/pi-roam/v1";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { HarnessesHere } from "../engine/here.ts";
import { HarnessLists } from "../engine/listed.ts";
import { HarnessNow, type Now } from "../engine/now.ts";
import {
	agentOf,
	as,
	code,
	engines,
	errorsOf,
	eventually,
	file,
	home,
	listing,
	log,
	makeSession,
	offered,
	owner,
	refresh,
	reports,
	restart,
	root,
	said,
	send,
	sessionOn,
	startsAt,
	subagent,
	thisDevice,
	thoughtsOf,
	viewOf,
} from "./engine-pi.ts";

afterEach(() => {
	for (const name of ["FAKE_ACP_SPEEDS", "FAKE_ACP_DEVIN"]) delete process.env[name];
});

type Level = "off" | "low" | "medium" | "high" | "max";
const on = (model: string, thinking: Level = "off") =>
	({ provider: engines, model: ids.model(model), thinking }) as Parameters<typeof makeSession>[0];
const rows = async () => (await offered(root)).find(({ provider }) => provider === engines)!.models;
const row = async (id: string) => (await rows()).find(({ model }) => String(model) === id);
const sets = async () =>
	(await log()).flatMap(({ set }) => (set === undefined || set.startsWith("mode=") ? [] : [set]));
const askedFor = async () => (await readFile(file("asked"), "utf8").catch(() => "")).split("\n").filter(Boolean);
const lists = () =>
	as(owner, async (ctx) => {
		const held = await ctx.get(HarnessLists, { workspace: home, provider: engines as never });
		return { lists: held.lists.value, details: held.details.value };
	});
const look = (again: boolean) =>
	as(owner, async (ctx) => withTicks(await ctx.get(HarnessesHere, { workspace: home }), "ask")!.look({ again }, ctx));
const runs = (session: SessionId, isThere: (now: Now) => boolean, name?: string) =>
	as(owner, async (ctx) => {
		const { main } = await agentOf(session, ctx);
		const conversation =
			name === undefined ? (await until(main, (key) => key !== null, ctx))! : await subagent(session, name);
		const held = withTicks(await ctx.get(HarnessNow, { session, conversation }), "read")!;
		return until(held.now, isThere, within("what it runs", ctx));
	});

it("offers every harness's models, efforts and speeds before its first use, without starting one", async () => {
	listing();
	await refresh();
	const all = (await rows()).map(({ model, thinkingLevels }) => `${model} ${thinkingLevels.join(",")}`);
	assert.deepEqual(
		all.filter((one) => one.includes("/")),
		[
			"antigravity/conductor off",
			"antigravity/star-4 low,medium,high",
			"claude-code/big low,medium,high,max",
			"claude-code/quick low,medium,high,max",
			"claude-code/quick+fast low,medium,high,max",
			"claude-code/small off",
			"codex/big low,medium,high",
			"codex/big+fast low,medium,high",
			"codex/small off",
			"devin/fusion-gpt-9-sidekick-small-1-medium low,high",
			"devin/gpt-9 off,low,high",
			"devin/gpt-9+fast high",
			"devin/swe-1-6-slow off",
			"devin/swe-2-flash-medium off",
			"opencode/maker/big off,low,high",
			"opencode/maker/group/thinker off",
		],
	);
	assert.equal((await row("codex/big+fast"))?.name, "Codex, its own agent: Big-6 · Fast");
	assert.deepEqual(await log(), [], "no harness was started");
	const { lists: kept, details } = await lists();
	const here = String(await thisDevice());
	assert.deepEqual(new Set(kept.map(({ machine, is }) => `${machine} ${is}`)), new Set([`${here} known`]));
	assert.ok(kept.every(({ at }) => Date.now() - at < 60_000));
	assert.deepEqual(
		details.find(({ harness, model }) => harness === "codex" && model === "big"),
		{
			harness: "codex",
			model: "big",
			first: "low",
			speeds: [{ id: "fast", about: "2x speed, increased usage", times: 0 }],
		},
	);
});

it("asks once when somebody looks, keeps the last good list when one fails, and asks anew with Look again", async () => {
	listing();
	const codexIs = (is: string) =>
		eventually(async () => (await lists()).lists.some((one) => one.harness === "codex" && one.is === is));
	await writeFile(file("slow"), "");
	// Who looks doesn't wait for the models.
	assert.ok((await look(false)).length > 0);
	await codexIs("asking");
	await Promise.all([look(false), look(false)]);
	await rm(file("slow"));
	await eventually(async () => (await row("codex/big")) !== undefined);
	await codexIs("known");
	assert.equal((await askedFor()).filter((one) => one === "codex").length, 1);
	await look(false);
	assert.equal((await askedFor()).filter((one) => one === "codex").length, 1, "it is fresh");

	await writeFile(file("fails"), "");
	await look(true);
	await codexIs("failed");
	assert.ok(await row("codex/big"), "what was known stays");
	await assert.rejects(refresh(), /none of them listed its models/);
	const session = await makeSession(on("codex/big", "low"));
	await send(session, "hello");
	await said(session, "heard: hello");

	await rm(file("fails"));
	await writeFile(file("more"), "");
	await look(true);
	await eventually(async () => (await row("codex/newest")) !== undefined);
	await eventually(async () => (await lists()).lists.every(({ is }) => is === "known"));
	// Known over a restart, and not asked again there: the lists are new.
	const count = (await askedFor()).length;
	await restart();
	assert.ok(await row("codex/newest"));
	await look(false);
	assert.equal((await askedFor()).length, count);
});

it("reads the lists by itself when a Pi starts that offers the harnesses already", async () => {
	assert.equal(await row("codex/big"), undefined);
	listing();
	await restart();
	await eventually(async () => (await row("codex/big+fast")) !== undefined);
	await eventually(async () => (await askedFor()).length === 5);
	assert.deepEqual(await log(), []);
});

it("runs the model, effort and speed that were chosen, and says what it runs", async () => {
	listing();
	process.env.FAKE_ACP_SPEEDS = "yes";
	await refresh();
	const session = await makeSession(on("codex/big+fast", "high"));
	await send(session, "hello");
	await said(session, "heard: hello");
	assert.deepEqual(await sets(), ["model=big", "effort=high", "fast-mode=fast"]);
	const now = await runs(session, ({ runs: { speed } }) => speed === "fast");
	assert.deepEqual([now.runs, now.asked], [{ model: "BIG", effort: "high", speed: "fast" }, null]);

	const change = (model: ReturnType<typeof on>) =>
		as(owner, async (ctx) => {
			const held = await agentOf(session, ctx);
			const conversation = (await until(held.main, (key) => key !== null, ctx))!;
			await withTicks(held, "configure")!.setModel({ conversation, model }, ctx);
		});
	// Off again with the plain model.
	await change(on("codex/big", "high"));
	await send(session, "slowly");
	await said(session, "heard: slowly");
	assert.equal((await sets()).at(-1), "fast-mode=off");
	// An effort Pi's picker shows as its lowest is what runs.
	await change(on("codex/big"));
	await send(session, "little");
	await said(session, "heard: little");
	await runs(session, ({ runs: { effort } }) => effort === "low");
	// The speed goes with its own default too.
	await change(on("codex/big+fast", "low"));
	await send(session, "fast");
	await said(session, "heard: fast");
	await change(on("codex"));
	await send(session, "by itself");
	await said(session, "heard: by itself");
	const itself = await runs(session, ({ runs: { model } }) => model === "Default");
	assert.deepEqual(itself.runs, { model: "Default", effort: "medium", speed: "" });
});

it("says so when a harness doesn't take the speed, at once or once it works, and goes on", async () => {
	listing();
	process.env.FAKE_ACP_SPEEDS = "refuses";
	await refresh();
	const session = await makeSession(on("codex/big+fast", "high"));
	await send(session, "hello");
	await said(session, "heard: hello");
	const now = await runs(session, ({ asked }) => asked !== null);
	assert.deepEqual(
		[now.runs.speed, now.asked, now.why],
		["", { model: "BIG", effort: "high", speed: "fast" }, "needs extra usage"],
	);
	assert.match(
		thoughtsOf(await viewOf(session)),
		/Codex works with BIG \(high, normal speed\), not as chosen \(high, fast\): needs extra usage\./,
	);
	process.env.FAKE_ACP_SPEEDS = "quietly";
	const other = await makeSession(on("codex/big+fast", "high"));
	await send(other, "hello");
	await said(other, "heard: hello");
	assert.equal((await runs(other, ({ asked }) => asked !== null)).runs.speed, "");
});

it("finds the id of an effort and a speed where they are part of it, and keeps a choice of before", async () => {
	listing();
	process.env.FAKE_ACP_DEVIN = "yes";
	await refresh();
	for (const [model, level, id] of [
		["devin/gpt-9", "low", "gpt-9-low"],
		["devin/gpt-9", "off", "gpt-9-none"],
		["devin/gpt-9+fast", "high", "gpt-9-high-priority"],
	] as const) {
		const session = await makeSession(on(model, level));
		await send(session, "hello");
		await said(session, "heard: hello");
		assert.equal((await sets()).at(-1), `model=${id}`);
		assert.equal((await runs(session, ({ runs: one }) => one.model === "GPT-9")).asked, null, model);
	}
});

it("gives each subagent its own model, effort and speed", async () => {
	listing();
	process.env.FAKE_ACP_SPEEDS = "yes";
	process.env.FAKE_ACP_DEVIN = "yes";
	await refresh();
	await startsAt("devin", "bypass");
	const session = await sessionOn([
		code(`const rows = await tools.pi__providers__model_provider__models({ query: "Codex Big Fast" });
			const { provider } = rows[0];
			const [quick] = rows[0].models;
			const spawn = (name, model, thinking) =>
				tools.pi__subagents__tools__spawn({ name, task: "hello", model: { provider, model, thinking } });
			return Promise.all([spawn("quick", quick.model, "high"), spawn("plain", "codex/big", "low"), spawn("dev", "devin/gpt-9+fast", "high")]);`),
		"Started.",
		"Noted.",
		"Noted.",
		"Noted.",
	]);
	await send(session, "Go.");
	await eventually(async () => (await reports(session)).length === 3);
	for (const [name, runsAs] of [
		["quick", { model: "BIG", effort: "high", speed: "fast" }],
		["plain", { model: "BIG", effort: "low", speed: "" }],
		["dev", { model: "GPT-9", effort: "high", speed: "fast" }],
	] as const) {
		const now = await runs(session, ({ runs: one }) => one.model === runsAs.model, name);
		assert.deepEqual([now.runs, now.asked], [runsAs, null], name);
	}
});

it("offers of Devin what the plan has: by its list, else once a session told it, and names it when a pick is refused", async () => {
	listing();
	await refresh();
	const devins = async () =>
		(await rows()).map(({ model }) => String(model)).filter((one) => one.startsWith("devin/"));
	assert.ok((await devins()).includes("devin/gpt-9"));
	assert.equal((await lists()).lists.find(({ harness }) => harness === "devin")?.mayHoldMore, true);
	// The stand-in's session has two, as the real one's on a free plan.
	const session = await makeSession(on("devin/gpt-9", "high"));
	await send(session, "hello");
	await eventually(async () => errorsOf(await viewOf(session)).length > 0);
	assert.match(
		errorsOf(await viewOf(session))[0]!,
		/Devin doesn't offer the model gpt-9 here, or your plan there lacks it\. It offers: SWE-2 Flash Medium, SWE-1\.6 Slow\./,
	);
	const two = ["devin/swe-1-6-slow", "devin/swe-2-flash-medium"];
	await eventually(async () => (await devins()).length === 2);
	assert.deepEqual(await devins(), two);
	await refresh();
	assert.deepEqual(await devins(), two, "its list brings none back");
	assert.equal((await lists()).lists.find(({ harness }) => harness === "devin")?.mayHoldMore, false);
});
