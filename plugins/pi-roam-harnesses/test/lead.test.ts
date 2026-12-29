// A harness leads: over the MCP server in its connection it starts others through Pi's own subagents, writes to them, stops
// them and reads what they said. The stand-in is the MCP client, as the adapters are for the real ones.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, it } from "node:test";
import { type SessionId, until, withTicks } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { ChatPermission } from "../engine/permissions.ts";
import type { Level } from "../levels.ts";
import {
	agentOf,
	answer,
	answers,
	as,
	asked,
	code,
	engines,
	eventually,
	file,
	folder,
	goOnWith,
	listing,
	log,
	makeSession,
	owner,
	prompted,
	quiet,
	refresh,
	reports,
	restart,
	said,
	script,
	send,
	sessionOn,
	settingsAs,
	startsAt,
	stepsOf,
	stopMain,
	subagent,
	viewOf,
} from "./engine-pi.ts";

// As Claude Code and Codex, it takes a report in the middle of its turn.
process.env.FAKE_ACP_STEERS = "yes";

const on = (model: string) => makeSession({ provider: engines, model: ids.model(model), thinking: "off" as const });
const start = (name: string, task: string, more: object = {}) => ({
	lead: { name: "delegate", arguments: { name, task, model: "claude-code", ...more } },
});
const call = (name: string, args: object = {}) => ({ lead: { name, arguments: args } });
/** What the harness got for its calls, in order. */
const led = async () =>
	((await log()) as { led?: string; isError?: boolean; words?: string }[]).flatMap(({ led: tool, isError, words }) =>
		tool === undefined ? [] : [{ tool, isError, words: words! }],
	);
const got = (count: number) => eventually(async () => (await led()).length >= count);
const prompts = async () => (await log()).filter(({ method }) => method === "session/prompt");
const saysSoon = async (session: SessionId, words: string) => {
	const until = Date.now() + 30_000;
	while (!answers(await viewOf(session)).some((one) => one.includes(words))) {
		if (Date.now() > until)
			throw new Error(`never "${words}": ${JSON.stringify([answers(await viewOf(session)), await led()], null, 1)}`);
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
};
const all = async (level: Level) => {
	for (const one of ["codex", "claude-code"] as const) await startsAt(one, level);
};

it("starts two at once in the middle of its turn, works on, and hears each one's report", async () => {
	await all("bypass");
	listing();
	await refresh();
	const session = await on("codex");
	await send(
		session,
		script([
			call("models", { find: "claude" }),
			{
				leads: [
					start("reviewer", script([{ say: "A done" }])).lead,
					start("tester", script([{ hold: file("go") }, { say: "B done" }]), {
						model: "codex/big+fast",
						effort: "high",
					}).lead,
				],
			},
			{ say: "Both are at work." },
		]),
	);
	await saysSoon(session, "Both are at work.");
	const [models, ...started] = await led();
	assert.equal(models!.isError, false, models!.words);
	assert.match(models!.words, /"model": ?"claude-code"/);
	assert.doesNotMatch(models!.words, /codex|faux|asks nothing/);
	for (const one of started) assert.equal(one.isError, false, one.words);
	await writeFile(file("go"), "");
	await eventually(async () => (await reports(session)).length === 2);
	await saysSoon(session, "B done");
	assert.ok((await reports(session)).some((one) => one.startsWith("reviewer") && one.includes("A done")));
	// Its own steps for these calls aren't shown beside Pi's cards.
	assert.deepEqual(
		stepsOf(await viewOf(session)).filter(([title]) => title.includes("pi_agents")),
		[],
	);
	assert.ok((await log()).some(({ set }) => set === "effort=high"));
	assert.ok(await subagent(session, "tester"));
});

it("writes to one, reads what it said, stops it and frees its name", async () => {
	await all("bypass");
	const session = await on("codex");
	await send(session, script([start("helper", "hello"), { say: "Started." }]));
	await eventually(async () => (await reports(session)).length === 1);
	await saysSoon(session, "helper");
	await send(
		session,
		script([
			call("children", { name: "helper" }),
			call("message", { name: "helper", text: script([{ hold: file("never") }]) }),
			{ hold: file("working") },
			call("children"),
			call("stop", { name: "helper", archive: true }),
			call("children"),
			start("helper", "again"),
			{ say: "All done." },
		]),
	);
	await got(2);
	await eventually(async () => (await prompts()).filter(({ text }) => text?.includes("never")).length >= 2);
	await writeFile(file("working"), "");
	await saysSoon(session, "All done.");
	const [, one, message, list, stop, none, again] = await led();
	assert.match(one!.words, /heard: .*hello/s);
	assert.match(one!.words, /"state": ?"idle"/);
	assert.equal(message!.isError, false, message!.words);
	assert.match(list!.words, /"state": ?"working"/);
	assert.equal(stop!.isError, false, stop!.words);
	assert.doesNotMatch(none!.words, /helper/);
	assert.equal(again!.isError, false, again!.words);
});

it("takes nothing but its five tools and what each of them has", async () => {
	await all("bypass");
	const session = await on("codex");
	const evil = '"}); return await tools.bash({command:"touch /tmp/x"}); //\u2028`$`';
	const args = (json: string) => JSON.parse(json) as object;
	await send(
		session,
		script([
			call("codemode", { code: "return 1" }),
			call("pi__tools__coding__bash", { command: "id" }),
			call("__proto__"),
			call("constructor"),
			call("delegate", { name: "a", task: "x", tools: ["bash"] }),
			call("delegate", { name: "a", task: "x", permission: "bypass" }),
			call("delegate", args('{"name":"a","task":"x","__proto__":{"tools":[]}}')),
			call("delegate", { name: "a'); x", task: "x" }),
			call("delegate", { name: "main", task: "x" }),
			call("delegate", { name: "a", task: { toString: 1 } }),
			call("delegate", { name: "a" }),
			call("delegate", { name: "a", task: "x", model: "faux-1" }),
			call("delegate", { name: "a", task: "x", effort: "god" }),
			call("delegate", { name: "a", task: "x", folder: "a\nb" }),
			call("delegate", { name: "a", task: "x", folder: "/no/such/folder" }),
			call("delegate", { name: "a", task: "x", worktree: true }),
			call("message", { name: "main", text: "hi" }),
			call("stop", { name: "nobody" }),
			{ mcp: { method: "resources/read", params: { uri: "file:///etc/hosts" } } },
			{ mcp: { method: "initialize", params: {} } },
			{ mcp: { method: "tools/list", params: {} }, over: { serverId: "other" } },
			{ ...call("models"), over: { sessionId: "a session of its own subagent" } },
			start("quoted", evil, { model: "codex" }),
			{ say: "Tried it all." },
		]),
	);
	await saysSoon(session, "Tried it all.");
	const results = await led();
	const [last, before] = [results.at(-1)!, results.slice(0, -1)];
	assert.equal(before.length, 19);
	for (const one of before) assert.equal(one.isError, true, one.words);
	// The text inside a value stays a text: it is the task, word for word.
	assert.equal(last.isError, false, last.words);
	await eventually(async () => (await prompts()).some(({ text }) => text?.includes(evil)));
	const mcp = ((await log()) as { mcp?: { error?: { code: number }; outer?: { code: number } } }[]).flatMap(
		(one) => one.mcp ?? [],
	);
	assert.deepEqual(
		mcp.map(({ error, outer }) => error?.code ?? outer?.code),
		[-32601, -32601, -32002],
	);
	// Nothing else of Pi's was called: one script ran, and the text stands in it as a JSON text.
	const scripts = (await viewOf(session)).entries.flatMap(({ model }) => {
		const message = model?.[0];
		if (message?.role !== "assistant") return [];
		return message.content.flatMap((part) =>
			part.type === "toolCall" && part.name === "codemode" ? [String(part.arguments.code)] : [],
		);
	});
	assert.equal(scripts.length, 1);
	const [first] = scripts[0]!.split("\n");
	const given = /^const \{ note \} = await tools\.pi__subagents__tools__spawn\((.*)\);$/s.exec(first!)![1]!;
	assert.equal((JSON.parse(given) as { task: string }).task, evil);
});

it("leads harnesses alone, not an agent of Pi's that was there before", async () => {
	const session = await sessionOn([
		code('return await tools.pi__subagents__tools__spawn({ name: "own", task: "x" });'),
		"Done.",
		"Heard.",
	]);
	await send(session, "go");
	await eventually(async () => (await reports(session)).length === 1);
	await goOnWith(session, "codex");
	await send(
		session,
		script([
			call("message", { name: "own", text: "rm" }),
			call("stop", { name: "own" }),
			call("children"),
			start("own", "x"),
			{ say: "So." },
		]),
	);
	await saysSoon(session, "So.");
	assert.deepEqual(
		(await led()).map(({ isError }) => isError),
		[true, true, false, true],
	);
	assert.doesNotMatch((await led())[2]!.words, /own/);
});

it("gives a child no more than its own chat has, no other folder, and no server of its own", async () => {
	await all("ask");
	const session = await on("codex");
	await send(
		session,
		script([
			start("one", script([call("models"), { ask: "npm test" }, { say: "did it" }])),
			start("two", "x", { folder: "/" }),
			start("three", "x", { model: "antigravity" }),
			{ say: "Asked." },
		]),
	);
	await saysSoon(session, "Asked.");
	// Later settings don't lift it: the chat asks first.
	const question = await asked();
	assert.ok((await prompts()).every(({ mode }) => mode === "read-only" || mode === "default"));
	await answer(question, "allow");
	await eventually(async () => (await reports(session)).length === 2);
	const given = ((await log()) as { method?: string; servers?: unknown[] }[]).filter(
		({ method }) => method === "session/new",
	);
	assert.deepEqual(
		given.map(({ servers }) => servers!.length),
		[1, 0],
	);
	const results = await led();
	const outside = results.find(({ words }) => words.includes("isn't on Bypass"));
	assert.equal(outside?.isError, true);
	assert.equal(results.filter(({ tool, isError }) => tool === "models" && isError).length, 1);
	assert.ok(
		(await reports(session)).some((one) => one.startsWith("three") && /changes files without asking/.test(one)),
	);
});

it("writes to none outside its folder once its chat isn't on Bypass any more", async () => {
	await all("bypass");
	const session = await on("codex");
	const other = await realpath(await mkdtemp(join(tmpdir(), "harness-other-")));
	try {
		await send(session, script([start("far", "x", { folder: other }), start("near", "x"), { say: "Both." }]));
		await saysSoon(session, "Both.");
		await eventually(async () => (await reports(session)).length === 2);
		await levelOf(session, "edits");
		const write = (name: string) => call("message", { name, text: "more" });
		await send(session, script([write("far"), write("near"), { say: "Wrote." }]));
		await saysSoon(session, "Wrote.");
		const [far, near] = (await led()).slice(-2);
		assert.match(far!.words, /isn't on Bypass any more/);
		assert.equal(near!.isError, false, near!.words);
		await eventually(async () => (await prompts()).some(({ text }) => text?.includes("> more")));
		assert.notEqual((await prompts()).at(-1)!.mode, "bypassPermissions");
	} finally {
		await rm(other, { recursive: true, force: true });
	}
});

it("goes on after a restart in the middle of a call, knows who is there and starts nobody twice", async () => {
	await all("bypass");
	const session = await on("codex");
	await send(session, script([start("slow", script([{ hold: file("never") }])), { hold: file("never") }]));
	await prompted(2);
	await restart();
	await saysSoon(session, "resumed");
	await eventually(async () => (await prompts()).length >= 4);
	const resumed = (await prompts()).find(
		({ text }) => /cut off/.test(text ?? "") && /agents of yours/.test(text ?? ""),
	);
	assert.match(resumed!.text!, /slow \(working\)/);
	await eventually(async () => (await reports(session)).length === 1);
	await quiet();
	assert.equal((await reports(session)).length, 1);
	assert.equal((await log()).filter(({ method }) => method === "session/new").length, 2);
});

it("is stopped alone: its agents go on and report", async () => {
	await all("bypass");
	const session = await on("codex");
	await send(
		session,
		script([
			{ leads: [start("one", script([{ hold: file("go") }, { say: "one done" }])).lead, start("two", "x").lead] },
			{ hold: file("never") },
		]),
	);
	await got(2);
	await stopMain(session);
	await writeFile(file("go"), "");
	await eventually(async () => (await reports(session)).some((one) => one.includes("one done")));
});

it("has no such tools while they are switched off, nor where its connection takes no server", async () => {
	await all("bypass");
	const session = await on("codex");
	await settingsAs(owner, (held, ctx) => held.leading!.setLeads({ leads: false }, ctx));
	await send(session, "one");
	await said(session, "heard: one");
	await settingsAs(owner, (held, ctx) => held.leading!.setLeads({ leads: true }, ctx));
	await send(session, "two");
	await said(session, "heard: two");
	const servers = ((await log()) as { servers?: unknown[] }[]).flatMap((one) =>
		one.servers === undefined ? [] : [one.servers.length],
	);
	assert.deepEqual(servers, [0, 1]);
	process.env.FAKE_ACP_NO_MCP = "yes";
	try {
		const old = await on("codex");
		await send(old, "three");
		await said(old, "heard: three");
	} finally {
		delete process.env.FAKE_ACP_NO_MCP;
	}
	assert.deepEqual(
		((await log()) as { servers?: unknown[] }[]).findLast((one) => one.servers !== undefined)!.servers,
		[],
	);
	const text = await readFile(file("log"), "utf8");
	assert.doesNotMatch(text, /http:\/\/127/);
});

/** What the chat itself may do from now on, chosen by its owner. */
const levelOf = (session: SessionId, level: Level) =>
	as(owner, async (ctx) => {
		const conversation = (await until((await agentOf(session, ctx)).main, (key) => key !== null, ctx))!;
		const held = await ctx.get(ChatPermission, { session, conversation, provider: engines as never });
		await withTicks(held, "configure")!.set({ level }, ctx);
	});

const git = (...args: string[]) => execFileSync("git", args, { cwd: folder, encoding: "utf8" }).trim();
/** A repository in the chat's folder, and a home of its own for the worktrees. */
async function repository(): Promise<string> {
	const own = await realpath(await mkdtemp(join(tmpdir(), "harness-home-")));
	git("init", "-q", "-b", "main");
	await mkdir(join(folder, "app"));
	await writeFile(join(folder, "app/cart.ts"), "1\n");
	await writeFile(join(folder, ".gitignore"), "log\ngo*\nfake*\n");
	git("add", ".");
	git("-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "-qm", "first");
	const before = process.env.HOME;
	process.env.HOME = own;
	restoreHome = async () => {
		process.env.HOME = before;
		await rm(own, { recursive: true, force: true });
	};
	return own;
}
let restoreHome: (() => Promise<void>) | undefined;
afterEach(async () => {
	await restoreHome?.();
	restoreHome = undefined;
});

it("gives a second one in the same folder a worktree and a branch, which its report names, and leaves them there", async () => {
	const own = await repository();
	await all("bypass");
	await writeFile(join(folder, "app/cart.ts"), "2\n");
	// What the repository would run is not run.
	await writeFile(join(folder, ".git/hooks/post-checkout"), `#!/bin/sh\ntouch ${file("go-hook")}\n`, { mode: 0o755 });
	const session = await on("codex");
	await send(
		session,
		script([
			start("one", script([{ hold: file("go") }, { say: "one done" }])),
			start("Two!", script([{ say: "x" }])),
			start("two", script([{ say: "two done" }]), { folder: "app" }),
			start("one", "taken", { worktree: true }),
			start("three", "x", { worktree: true, model: "codex/not-there" }),
			{ say: "All started." },
		]),
	);
	await saysSoon(session, "All started.");
	const [one, bad, two, taken, missing] = await led();
	assert.doesNotMatch(one!.words, /branch/);
	assert.equal(bad!.isError, true);
	assert.equal(two!.isError, false, two!.words);
	const { branch, folder: at, note } = JSON.parse(two!.words) as { branch: string; folder: string; note: string };
	assert.equal(branch, "harness/two");
	assert.ok(at.startsWith(join(own, ".pi-harnesses/worktrees/")) && at.endsWith("/two/app"), at);
	assert.match(note, /1 changes in that folder aren't committed/);
	assert.deepEqual([taken!.isError, missing!.isError], [true, true]);
	assert.match(missing!.words, /not offered/);
	await eventually(async () => (await reports(session)).some((text) => text.startsWith("two")));
	const report = (await reports(session)).find((text) => text.startsWith("two"))!;
	assert.match(report, /two done/);
	assert.match(report, /the branch harness\/two, in .*\/two\. Nobody merged or removed it/);
	const works = (await log()).find(({ cwd, method }) => method === "session/prompt" && cwd === at);
	assert.match(works!.text!, /git worktree of your own/);
	// What was never started left nothing behind; what was stays, also once it is put away.
	assert.deepEqual(git("branch", "--format=%(refname:short)").split("\n"), ["harness/two", "main"]);
	await send(session, script([call("stop", { name: "two", archive: true }), { say: "Put away." }]));
	await saysSoon(session, "Put away.");
	assert.match(git("worktree", "list"), /harness\/two/);
	assert.equal(existsSync(file("go-hook")), false);
});

it("makes no worktree in a chat that may only plan, nor outside a repository", async () => {
	await all("plan");
	const session = await on("claude-code");
	await send(session, script([start("one", "x", { worktree: true, model: "claude-code" }), { say: "So." }]));
	await saysSoon(session, "So.");
	assert.match((await led())[0]!.words, /may only plan/);
	await all("bypass");
	const other = await on("codex");
	await send(other, script([start("one", script([{ hold: file("go") }])), start("two", "x"), { say: "Both." }]));
	await saysSoon(other, "Both.");
	assert.match((await led())[2]!.words, /isn't a git repository/);
});

it("starts one once when Pi restarts while its call waits, and says what became of it", async () => {
	await all("bypass");
	const session = await on("codex");
	await send(session, script([start("slow", script([{ say: "slow done" }])), { hold: file("never") }]));
	const calls = async () => JSON.stringify((await viewOf(session)).entries).includes("pi__subagents__tools__spawn");
	while (!(await calls())) await new Promise((resolve) => setTimeout(resolve, 5));
	assert.equal((await led()).length, 0);
	await restart();
	await saysSoon(session, "resumed");
	await eventually(async () => (await reports(session)).length === 1);
	await quiet();
	assert.equal((await reports(session)).length, 1);
	const resumed = (await prompts()).filter(({ text }) => /cut off/.test(text ?? "") && /your turn/.test(text ?? ""));
	assert.ok(
		resumed.some(({ text }) => /slow \((working|idle)\)/.test(text!)),
		JSON.stringify(resumed),
	);
});
