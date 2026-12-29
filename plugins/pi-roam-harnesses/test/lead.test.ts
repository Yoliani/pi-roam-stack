// A harness leads: over the MCP server in its connection it starts others through Pi's own subagents, writes to them, stops
// them and reads what they said. The stand-in is the MCP client, as the adapters are for the real ones.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { ids, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import type { Level } from "../levels.ts";
import {
	answer,
	answers,
	asked,
	code,
	engines,
	eventually,
	file,
	folder,
	goOnWith,
	home,
	levelTo,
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
	t,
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
	assert.doesNotMatch(models!.words, /codex|asks nothing/);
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
	const given = /^const \{ note, conversation \} = await tools\.pi__subagents__tools__spawn\((.*)\);$/s.exec(
		first!,
	)![1]!;
	assert.equal((JSON.parse(given) as { task: string }).task, evil);
});

/** One more of Pi's providers, whose agent answers `script`; its models start with `faux-1`. */
const pis = async (answers: string[], name = "Other") => {
	const provider = await testModelProvider(t, { workspace: home, by: owner, name, script: answers }, context);
	return { provider, id: `pi/${provider.slice(-8)}/faux-1` };
};

it("starts Pi's own agent in every permission, writes to it, reads and stops it, and hears its reports", async () => {
	for (const level of ["plan", "ask", "edits", "auto", "bypass", "own"] as const) {
		await startsAt("claude-code", level);
		const { id } = await pis(["It has 3 rows.", "Now 4 rows."], `Pi ${level}`);
		const session = await on("claude-code");
		await send(session, script([start("counter", "Count the rows.", { model: id }), { say: "Counting." }]));
		await eventually(async () => (await reports(session)).length === 1);
		assert.match((await reports(session))[0]!, /^counter answered: It has 3 rows\./, level);
		await saysSoon(session, "3 rows");
		// As the chat is, so is the harness; its agent of Pi's works all the same, also once the chat may do less.
		if (level !== "plan") await levelTo(session, "plan");
		await send(session, script([call("message", { name: "counter", text: "Again." }), { say: "Asked again." }]));
		await eventually(async () => (await reports(session)).length === 2);
		await saysSoon(session, "4 rows");
		const before = (await led()).length;
		await send(
			session,
			script([
				call("children", { name: "counter" }),
				call("stop", { name: "counter", archive: true }),
				call("children"),
				{ say: `Over ${level}.` },
			]),
		);
		await saysSoon(session, `Over ${level}.`);
		const [read, stop, none] = (await led()).slice(before);
		assert.match(read!.words, /"answer": ?"Now 4 rows\."/);
		assert.match(read!.words, new RegExp(`"model": ?"${id}"`));
		assert.equal(stop!.isError, false, stop!.words);
		assert.doesNotMatch(none!.words, /counter/);
	}
	// It was asked about none of it, and nobody else was started.
	const started = (await log()).filter(({ method }) => method === "session/new");
	assert.equal(started.length, 6);
});

it("lists Pi's models beside the harnesses', neither hiding the other, and tells the same one at two providers apart", async () => {
	await all("bypass");
	process.env.FAKE_ACP_MODELS = Array.from({ length: 80 }, (_, n) => `m${n}`).join(",");
	try {
		const one = await pis(["From one."], "First place");
		const two = await pis(["From two."], "Second place");
		assert.notEqual(one.id, two.id);
		const session = await on("codex");
		await send(session, "learn");
		await said(session, "heard: learn");
		await send(
			session,
			script([
				call("models"),
				call("models", { find: "agent faux second" }),
				start("a", "x", { model: one.id }),
				start("b", "x", { model: two.id }),
				start("c", "x", { model: "pi/00000000/faux-1" }),
				start("d", "x", { model: `${one.id}-not-there` }),
				start("e", "x", { model: one.provider }),
				start("f", "x", { model: `pi/${engines.slice(-8)}/codex` }),
				start("g", "x", { model: `pi/${one.provider}/faux-1` }),
				start("h", "x", { model: "faux-1" }),
				{ say: "Tried." },
			]),
		);
		await saysSoon(session, "Tried.");
		const [models, found, a, b, ...wrong] = await led();
		const told = JSON.parse(models!.words) as {
			harnesses: { model: string }[];
			pisAgents: { model: string; name: string }[];
			moreHarnesses: number;
		};
		assert.equal(told.harnesses.length + told.pisAgents.length, 60);
		assert.ok(told.moreHarnesses > 0 && told.harnesses.every(({ model }) => !model.startsWith("pi/")));
		assert.ok([one, two].every(({ id }) => told.pisAgents.some(({ model }) => model === id)));
		const second = JSON.parse(found!.words) as typeof told;
		assert.deepEqual(second.harnesses, []);
		assert.ok(second.pisAgents.every(({ name }) => /^Pi's agent on .* \(Second place\)$/.test(name)));
		assert.deepEqual([a!.isError, b!.isError], [false, false], `${a!.words} ${b!.words}`);
		await eventually(async () => (await reports(session)).length === 2);
		assert.deepEqual((await reports(session)).sort(), ["a answered: From one.", "b answered: From two."]);
		assert.equal(wrong.length, 6);
		for (const one of wrong) assert.match(one.words, /There is no model/);
	} finally {
		delete process.env.FAKE_ACP_MODELS;
	}
});

it("can't write to or stop an agent of Pi's that somebody else started", async () => {
	await startsAt("codex", "bypass");
	const session = await sessionOn([
		code('return await tools.pi__subagents__tools__spawn({ name: "own", task: "x" });'),
		"Done.",
		"Heard.",
	]);
	await send(session, "go");
	await eventually(async () => (await reports(session)).length === 1);
	await goOnWith(session, "codex");
	const { id } = await pis(["Mine answers."]);
	await send(
		session,
		script([
			call("message", { name: "own", text: "rm" }),
			call("stop", { name: "own" }),
			start("own", "x", { model: id }),
			start("mine", "x", { model: id }),
			call("children"),
			{ say: "So." },
		]),
	);
	await saysSoon(session, "So.");
	const results = await led();
	assert.deepEqual(
		results.map(({ isError }) => isError),
		[true, true, true, false, false],
	);
	assert.match(results[2]!.words, /didn't start and can't write to/);
	assert.match(results[4]!.words, /mine/);
	assert.doesNotMatch(results[4]!.words, /"own"/);
});

it("lets Pi's agent start nobody, and still leads it after a restart", async () => {
	await all("bypass");
	const tried = `const out = []; for (const tool of ["spawn", "stop"]) try { await tools["pi__subagents__tools__" + tool]({ name: "x", task: "x" }); out.push("did " + tool); } catch (error) { out.push("no " + tool); } return out.join();`;
	const { id } = await pis([code(tried), "Tried.", "After the restart."]);
	const session = await on("codex");
	await send(session, script([start("climber", "x", { model: id }), { say: "Started." }]));
	await eventually(async () => (await reports(session)).length === 1);
	const child = JSON.stringify((await viewOf(session, await subagent(session, "climber"))).entries);
	assert.match(child, /no spawn,no stop/);
	await saysSoon(session, "Started.");
	await restart();
	await send(
		session,
		script([call("children"), call("message", { name: "climber", text: "Go on." }), { say: "Wrote." }]),
	);
	await saysSoon(session, "Wrote.");
	const [list, wrote] = (await led()).slice(-2);
	assert.match(list!.words, /climber/);
	assert.equal(wrote!.isError, false, wrote!.words);
	await eventually(async () => (await reports(session)).some((one) => one.includes("After the restart.")));
});

it("gives Pi's agent another folder and a worktree in every permission, and a harness beside it still neither", async () => {
	await repository();
	await startsAt("claude-code", "plan");
	const { id } = await pis(["Done there."]);
	const session = await on("claude-code");
	await send(
		session,
		script([
			start("pis", "x", { model: id, worktree: true }),
			start("elsewhere", "x", { model: id, folder: "/" }),
			start("harness", "x", { worktree: true }),
			start("far", "x", { folder: "/" }),
			{ say: "Tried." },
		]),
	);
	await saysSoon(session, "Tried.");
	const [pisOwn, elsewhere, harness, far] = await led();
	assert.match(pisOwn!.words, /harness\/pis/);
	assert.equal(elsewhere!.isError, false, elsewhere!.words);
	assert.match(harness!.words, /may only plan/);
	assert.match(far!.words, /isn't on Bypass/);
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
		await levelTo(session, "edits");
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

// Who is back first after a restart is chance: so each order is held here.
for (const [last, state] of [
	["claude-code", "working"],
	["codex", "done, its report is on its way to you"],
] as const)
	it(`goes on after a restart in the middle of a call, knows that its agent is ${state.split(",")[0]}, and starts nobody twice`, async () => {
		await all("bypass");
		const session = await on("codex");
		await send(session, script([start("slow", script([{ hold: file("never") }])), { hold: file("never") }]));
		await prompted(2);
		process.env.FAKE_ACP_HOLDS = `${last}=${file("go-back")}`;
		try {
			await restart();
			const resumed = async () => (await prompts()).find(({ text }) => /agents of yours/.test(text ?? ""))?.text;
			if (last === "claude-code") await eventually(async () => (await resumed()) !== undefined);
			else
				await eventually(async () => {
					const inbox = (await viewOf(session)).docs["pi.inbox"] as { items?: unknown[] } | undefined;
					return (inbox?.items?.length ?? 0) > 0;
				});
			await writeFile(file("go-back"), "");
			await saysSoon(session, "resumed");
			await eventually(async () => (await resumed()) !== undefined);
			assert.ok((await resumed())!.includes(`slow (${state})`), await resumed());
			await eventually(async () => (await reports(session)).length === 1);
			await quiet();
			assert.equal((await reports(session)).length, 1);
			assert.equal((await log()).filter(({ method }) => method === "session/new").length, 2);
		} finally {
			delete process.env.FAKE_ACP_HOLDS;
		}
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

it("never starts one twice when Pi restarts while its call waits, and says truly whether it is there", async () => {
	await all("bypass");
	// The call may be cut before Pi made the agent, while it does, or after: each is a different moment of the same call.
	for (const [n, ms] of [0, 18, 30, 60].entries()) {
		const session = await on("codex");
		const before = (await prompts()).length;
		await send(session, script([start(`slow${n}`, script([{ say: "slow done" }])), { hold: file("never") }]));
		const calls = async () => JSON.stringify((await viewOf(session)).entries).includes("pi__subagents__tools__spawn");
		while (!(await calls())) await new Promise((resolve) => setTimeout(resolve, 2));
		await new Promise((resolve) => setTimeout(resolve, ms));
		await restart();
		await saysSoon(session, "resumed");
		const resumed = (await prompts())
			.slice(before)
			.map(({ text }) => text ?? "")
			.find((text) => /cut off/.test(text) && /agents/.test(text))!;
		const isThere = new RegExp(`slow${n} \\((working|idle|done, its report is on its way to you)\\)`).test(resumed);
		if (isThere) await eventually(async () => (await reports(session)).length > 0);
		else
			assert.match(resumed, /You have no agents at work or waiting\. One you were about to start wasn't started\./);
		await quiet();
		assert.equal((await reports(session)).length, isThere ? 1 : 0, `after ${ms} ms`);
		// Its task, not its report to the one that started it.
		const given = (await prompts())
			.slice(before)
			.filter(({ text }) => text?.startsWith("Another agent gives you the task"));
		assert.ok(given.length <= (isThere ? 1 : 0), `after ${ms} ms`);
	}
});
