// OpenCode, Antigravity and Devin lead too: by HTTP on this machine, as they take no server over their connection. Each tells
// its calls in its own way, and only one that the chat's own agent made is done, whoever has the token.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import { ids, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { runs, tellsOf } from "../engine/lead-calls.ts";
import {
	alive,
	answers,
	as,
	asked,
	code,
	engines,
	eventually,
	file,
	home,
	log,
	mainOf,
	makeSession,
	owner,
	prompted,
	questionOf,
	quiet,
	reports,
	restart,
	said,
	script,
	send,
	sessionOn,
	startsAt,
	stepsOf,
	stopMain,
	t,
	tool,
	viewOf,
} from "./engine-pi.ts";

const THREE = ["opencode", "antigravity", "devin"] as const;
const on = (model: string) => makeSession({ provider: engines, model: ids.model(model), thinking: "off" as const });
const call = (name: string, args: object = {}) => ({ name, arguments: args });
const start = (name: string, task: string, more: object = {}) => ({
	lead: call("delegate", { name, task, model: "claude-code", ...more }),
});
type Line = {
	calls?: string;
	led?: string;
	isError?: boolean;
	words?: string;
	ownLed?: { result?: { isError: boolean; content: { text: string }[] } };
	http?: [number, string];
	servers?: { type: string; url: string; headers: { name: string; value: string }[] }[];
	args?: string[];
	pid: number;
	method?: string;
	text?: string;
	texts?: string[];
};
const lines = async () => (await log()) as unknown as Line[];
const led = async () => (await lines()).filter(({ led: tool }) => tool !== undefined);
const saysSoon = (session: SessionId, words: string) =>
	eventually(async () => answers(await viewOf(session)).some((one) => one.includes(words)));

for (const harness of THREE)
	it(`lets ${harness} start others, write to them and hear them, and shows each call once`, async () => {
		for (const one of [harness, "claude-code"] as const) await startsAt(one, "bypass");
		const session = await on(harness);
		await send(session, script([start("helper", "hello"), { lead: call("children") }, { say: "Started." }]));
		await eventually(async () => (await reports(session)).length === 1);
		await saysSoon(session, "Started.");
		await send(
			session,
			script([
				{ lead: call("message", { name: "helper", text: "more" }) },
				{ lead: call("models") },
				{ say: "Wrote." },
			]),
		);
		await saysSoon(session, "Wrote.");
		await eventually(async () => (await reports(session)).length === 2);
		for (const one of await led()) assert.equal(one.isError, false, one.words);
		assert.equal((await led()).length, 4);
		assert.deepEqual(
			stepsOf(await viewOf(session)).filter(([title]) => /pi_agents|Tool/.test(title)),
			[],
		);
		const [server] = (await lines()).find(({ servers }) => servers?.length === 1)!.servers!;
		assert.equal(server!.type, "http");
		assert.match(server!.url, /^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
		// The one it started gets none.
		assert.equal((await lines()).filter(({ servers }) => servers?.length === 0).length, 1);
		assert.deepEqual(t.errors, []);
	});

it("does no call that the chat's own agent didn't make: not a subagent's, nor one with the token alone", async () => {
	for (const harness of THREE) {
		await startsAt(harness, "bypass");
		const session = await on(harness);
		const lead = call("delegate", { name: "x", task: "x", model: "claude-code" });
		await send(
			session,
			script([
				{ own: { name: "climber", task: "x", steps: [{ lead }, { lead, unsigned: true }] } },
				// Nobody told of this one.
				{ ...start("quiet", "x"), silent: true },
				{ say: "Tried." },
			]),
		);
		await saysSoon(session, "Tried.");
	}
	const own = (await lines()).flatMap(({ ownLed }) => ownLed ?? []);
	assert.equal(own.length, 6);
	for (const { result } of own) assert.match(result!.content[0]!.text, /didn't see the agent of this chat itself/);
	for (const one of await led()) assert.match(one.words!, /didn't see the agent/);
	assert.equal((await lines()).filter(({ servers }) => servers !== undefined).length, 3, "nobody was started");
});

it("does one call for one that was told, also told a moment late, and none for one that is over", async () => {
	for (const harness of THREE) {
		await startsAt(harness, "bypass");
		const session = await on(harness);
		const before = (await led()).length;
		await send(
			session,
			script([
				{ lead: call("children"), twice: true },
				{ lead: call("children"), tellsAfter: 1_500 },
				{ lead: call("children"), isEnded: true },
				{ say: "Tried." },
			]),
		);
		await saysSoon(session, "Tried.");
		const [one, other, late, ended, ...more] = (await led()).slice(before);
		assert.deepEqual([one!.isError, other!.isError].sort(), [false, true], harness);
		assert.deepEqual([late!.isError, ended!.isError, more.length], [false, true, 0], harness);
		// What it is told keeps it from trying without end.
		assert.match(ended!.words!, /Nothing was done.*once more.*stop trying.*tell the person/s);
	}
});

it("does eight calls of one script, at once or one after another, and none of one that ended", async () => {
	await startsAt("opencode", "bypass");
	const session = await on("opencode");
	const refused = async (step: object, says: string) => {
		const before = (await led()).length;
		await send(session, script([step, { say: says }]));
		await saysSoon(session, says);
		return (await led()).slice(before).flatMap(({ isError, words }) => (isError ? [words!] : []));
	};
	const runs = call("children");
	for (const [says, inTurn] of [
		["At once.", false],
		["In turn.", true],
	] as const) {
		// The next script has its own eight.
		const over = await refused({ runs, times: 10, inTurn }, says);
		assert.equal(over.length, 2, says);
		for (const words of over) assert.match(words, /at most 8 calls.*Call the tool directly/s);
	}
	const [ended, ...more] = await refused({ runs, isEnded: true }, "Ended.");
	assert.match(ended!, /didn't see the agent of this chat itself/);
	assert.equal(more.length, 0);
});

it("does no call of a script that began while a subagent worked, also once that one is done", async () => {
	for (const one of ["opencode", "claude-code"] as const) await startsAt(one, "bypass");
	const session = await on("opencode");
	// It ends while the call waits: the call may have been its own.
	const own = { name: "behind", task: "x", behind: true, steps: [{ tool: tool("x", "ends") }] };
	await send(session, script([{ own }, { runs: call("children") }, { say: "Waited." }]));
	// Not a time from the message on: the harness may take long to start.
	await eventually(async () => (await lines()).some(({ calls }) => calls !== undefined));
	await quiet();
	await writeFile(file("ends"), "");
	await saysSoon(session, "Waited.");
	assert.deepEqual(
		(await led()).map(({ isError }) => isError),
		[true],
	);
	assert.match((await led())[0]!.words!, /a subagent of your own is at work/);
});

it("keeps the key out of the chat and of every error, whatever the harness repeats", async () => {
	for (const harness of THREE) {
		await startsAt(harness, "bypass");
		for (const leak of ["fail", "crash"]) {
			const session = await on(harness);
			await send(session, script([{ leak }]));
			await eventually(async () => JSON.stringify(await viewOf(session)).includes("bad header"));
			const all = JSON.stringify(await viewOf(session));
			const keys = (await lines()).flatMap(
				({ servers }) => servers?.[0]?.headers[0]?.value.replace("Bearer ", "") ?? [],
			);
			assert.ok(keys.length > 0);
			for (const key of keys) assert.ok(!all.includes(key), `${harness} ${leak}`);
			assert.match(all, /given Bearer \[hidden\]/);
		}
	}
});

it("shows the harness's own step for a call that Pi didn't do", async () => {
	await startsAt("opencode", "bypass");
	const session = await on("opencode");
	await send(
		session,
		script([{ lead: call("nothing_such") }, { lead: call("delegate", { name: "x" }) }, { say: "Tried." }]),
	);
	await saysSoon(session, "Tried.");
	assert.deepEqual(
		stepsOf(await viewOf(session)).map(([title]) => title),
		["pi_agents_nothing_such", "pi_agents_delegate"],
	);
});

it("takes one call told for one, and only as it was told", () => {
	const told = (update: object) => ({ id: "1", told: update as never, used: 0 });
	const wanted = { tool: "stop", args: { name: "a" } } as const;
	const fields = ["name", "archive"];
	const as = (rawInput: object, more: object = {}) =>
		told({ title: "pi_agents_stop", name: "pi_agents_stop", rawInput, ...more });
	assert.ok(tellsOf(as({ name: "a" }), wanted, fields));
	assert.ok(!tellsOf(as({ name: "b" }), wanted, fields));
	assert.ok(!tellsOf(as({ name: "a", archive: true }), wanted, fields));
	assert.ok(!tellsOf(as({}), wanted, fields));
	assert.ok(!tellsOf(told({ title: "stop", name: "stop", rawInput: { name: "a" } }), wanted, fields));
	assert.ok(!tellsOf(told({ rawInput: { server: "other", tool: "stop", arguments: { name: "a" } } }), wanted, fields));
	assert.ok(
		tellsOf(told({ rawInput: { server: "pi_agents", tool: "stop", arguments: '{"name":"a"}' } }), wanted, fields),
	);
	assert.ok(
		tellsOf(
			told({ rawInput: { ServerName: "pi_agents_2", ToolName: "stop", Arguments: { name: "a" } } }),
			wanted,
			fields,
		),
	);
	// A command that only names the tool isn't a call of it.
	assert.ok(
		!tellsOf(told({ title: "echo pi_agents_stop", rawInput: { command: "echo pi_agents_stop" } }), wanted, fields),
	);
	assert.ok(runs(told({ name: "execute", rawInput: { code: "tools.pi_agents.stop({})" } }), wanted));
	assert.ok(!runs(told({ name: "shell", rawInput: { command: "tools.pi_agents.stop({})" } }), wanted));
	assert.ok(!runs(told({ name: "execute", rawInput: { code: "tools.pi_agents.children({})" } }), wanted));
});

it("takes a script's call while no subagent works, and Antigravity's by the tool that calls any", async () => {
	for (const one of ["opencode", "antigravity", "claude-code"] as const) await startsAt(one, "bypass");
	const session = await on("opencode");
	const run = { runs: call("children") };
	await send(
		session,
		script([
			run,
			{ own: { name: "behind", task: "x", behind: true, steps: [{ hold: "/never" }] } },
			run,
			{ say: "Ran." },
		]),
	);
	// Its subagent never ends, so the chat's turn stays open.
	await eventually(async () => (await led()).length === 2);
	assert.deepEqual(
		(await led()).map(({ isError }) => isError),
		[false, true],
	);
	await stopMain(session);
	process.env.FAKE_ACP_LAZY = "yes";
	try {
		const lazy = await on("antigravity");
		await send(lazy, script([{ lead: call("children") }, { say: "Lazy." }]));
		await saysSoon(lazy, "Lazy.");
		assert.equal((await led()).at(-1)!.isError, false);
	} finally {
		delete process.env.FAKE_ACP_LAZY;
	}
});

it("answers nobody else on its port, says nothing of why, and is gone with its harness", async () => {
	await startsAt("opencode", "bypass");
	const session = await on("opencode");
	const wrong = [
		{ headers: { authorization: "" } },
		{ headers: { authorization: `Bearer ${"x".repeat(43)}` } },
		{ headers: { origin: "http://127.0.0.1" } },
		{ headers: { origin: "null" } },
		{ headers: { host: "localhost:80" } },
		{ headers: { host: "evil.example" } },
		{ headers: { "sec-fetch-site": "cross-site" } },
		{ method: "GET" },
		{ method: "OPTIONS" },
		{ path: "/" },
		{ headers: { "content-type": "text/plain" } },
		{ body: "BIG" },
		{ body: "{" },
		{ body: '[{"jsonrpc":"2.0","id":1,"method":"tools/list"}]' },
	];
	await send(session, script([{ http: {} }, ...wrong.map((http) => ({ http })), { say: "Knocked." }]));
	await said(session, "Knocked.");
	const got = (await lines()).flatMap(({ http }) => (http === undefined ? [] : [http]));
	assert.equal(got[0]![0], 200);
	assert.deepEqual(
		got.slice(1).map(([status]) => status),
		[401, 401, 403, 403, 403, 403, 403, 405, 405, 404, 415, 413, 400, 400],
	);
	for (const [, words] of got.slice(1, 12)) assert.equal(words, "");
	const { servers, pid } = (await lines()).find((one) => one.servers !== undefined)!;
	const { url, headers } = servers![0]!;
	// Each process has its own, and the old one's port is closed.
	await restart();
	await eventually(async () => !alive(pid));
	await assert.rejects(fetch(url, { method: "POST" }));
	await send(session, "again");
	await said(session, "heard: again");
	const next = (await lines()).filter((one) => one.servers !== undefined).at(-1)!.servers![0]!;
	assert.notEqual(next.headers[0]!.value, headers[0]!.value);
});

it("lets no token out of the harness's stdin: not into arguments, the environment, or what Pi keeps", async () => {
	await startsAt("devin", "bypass");
	const session = await on("devin");
	await send(session, script([start("one", "x"), { hold: "/never" }]));
	await prompted(2);
	const line = (await lines()).find((one) => one.servers?.length === 1)!;
	const token = line.servers![0]!.headers[0]!.value.replace("Bearer ", "");
	assert.equal(token.length, 43);
	assert.ok(!execFileSync("ps", ["-Aww", "-o", "args="], { encoding: "utf8" }).includes(token));
	assert.ok(
		!execFileSync("ps", ["eww", "-o", "command=", "-p", String(line.pid)], { encoding: "utf8" }).includes(token),
	);
	assert.ok(!JSON.stringify(await viewOf(session)).includes(token));
	let read = 0;
	const look = async (folder: string): Promise<void> => {
		for (const one of await readdir(folder, { withFileTypes: true })) {
			const at = join(folder, one.name);
			if (one.isDirectory()) await look(at);
			else if (one.isFile()) {
				read++;
				assert.ok(!(await readFile(at)).includes(token), at);
			}
		}
	};
	await look(t.dataDir);
	assert.ok(read > 0);
	assert.ok(!t.errors.join().includes(token));
});

it("asks the person as before when the harness asks first, and gives its children no more than it has", async () => {
	await startsAt("opencode", "ask");
	await startsAt("claude-code", "bypass");
	const session = await on("opencode");
	await send(session, script([start("asker", script([{ ask: "npm test" }])), { say: "Asked." }]));
	await saysSoon(session, "Asked.");
	assert.equal((await questionOf(await asked())).title, "npm test");
});

/** The reports, without what every task begins with. */
const told = async (session: SessionId) =>
	(await reports(session)).map((one) => one.replace(/Another agent gives you.*?\n\n/s, "")).sort();

/** A person's message with an `@` of each model, as the message box sends it. */
const mentioning = (
	session: SessionId,
	before: string,
	models: readonly { provider: string; model: string }[],
	after: string,
) =>
	as(owner, async (ctx) =>
		withTicks(await mainOf(session, ctx), "send")!.submit(
			{
				parts: [
					before,
					...models.map((subject) => ({
						kind: "mention",
						type: "pi.providers.model",
						label: subject.model,
						subject,
					})),
					after,
				] as never,
				whenBusy: "followUp",
				requestId: uuidv7(),
			},
			ctx,
		),
	);

it("starts whom a person names with @, by what the mention says, and by the names people use", async () => {
	for (const one of ["opencode", "codex", "claude-code"] as const) await startsAt(one, "bypass");
	const provider = await testModelProvider(
		t,
		{ workspace: home, by: owner, name: "Mine", script: ["From Pi's agent."] },
		context,
	);
	const session = await on("opencode");
	await mentioning(
		session,
		"Let ",
		[
			{ provider: engines, model: "codex" },
			{ provider, model: "faux-1" },
		],
		" do it",
	);
	await prompted(1);
	const heard = (await log()).find(({ method }) => method === "session/prompt")!.text!;
	const named = [...heard.matchAll(/<mention [^>]*provider="([^"]+)" model="([^"]+)"/g)].map(
		([, by, model]) => `${by}/${model}`,
	);
	assert.equal(named.length, 2, heard);
	await send(
		session,
		script([
			start("one", "first", { model: named[0] }),
			start("two", "second", { model: named[1] }),
			start("three", "third", { model: "Claude Code" }),
			start("four", "x", { model: `${"0".repeat(8)}-0000-0000-0000-${"0".repeat(12)}/faux-1` }),
			{ say: "All on it." },
		]),
	);
	await saysSoon(session, "All on it.");
	await eventually(async () => (await reports(session)).length === 3);
	assert.deepEqual(await told(session), [
		"one answered: heard: first",
		"three answered: heard: third",
		"two answered: From Pi's agent.",
	]);
	assert.match((await led()).at(-1)!.words!, /There is no model/);
});

/**
 * Has `harness` start three, each reporting while it is at the next: every report has to reach it, once, also the one that comes
 * when its turn is over and Pi hasn't read that yet.
 */
async function startsThree(harness: string): Promise<SessionId> {
	const session = await on(harness);
	const from = (await lines()).length;
	const calls = (await led()).length;
	const steps = [
		start("quick", "x"),
		{ hold: file(`go-${harness}`) },
		start("later", "y"),
		// Here the first one's report is there to be given: the turn has more to start.
		{ hold: file(`on-${harness}`) },
		start("last", "z"),
		{ say: "All three." },
	];
	await send(session, script(steps));
	await eventually(async () => (await led()).length === calls + 1);
	await quiet();
	await writeFile(file(`go-${harness}`), "");
	await eventually(async () => (await led()).length === calls + 2);
	await quiet();
	await writeFile(file(`on-${harness}`), "");
	await saysSoon(session, "All three.");
	await eventually(async () => (await reports(session)).length === 3);
	// Each report reached it, once.
	const heard = async () =>
		(await lines())
			.slice(from)
			.filter(({ method }) => method === "session/prompt")
			.map(({ texts, text }) => (texts ?? [text ?? ""]).join("\n"))
			.join("\n");
	for (const name of ["quick", "later", "last"])
		await eventually(async () => (await heard()).split(`Written by another agent, "${name}"`).length - 1 === 1);
	return session;
}

it("goes on starting others when the first one's report comes in the middle of its turn, and hears a person at once", async () => {
	for (const one of [...THREE, "claude-code"] as const) await startsAt(one, "bypass");
	for (const harness of THREE) {
		const session = await startsThree(harness);
		assert.deepEqual((await led()).map(({ isError }) => isError).filter(Boolean), []);
		const before = (await log()).filter(({ method }) => method === "session/prompt").length;
		await send(
			session,
			script([{ tool: tool("npm test", `ran-${harness}`) }, { hold: "/never" }, { say: "Not said." }]),
		);
		await prompted(before + 1);
		await quiet();
		// As the message box sends it while a turn runs.
		await as(owner, async (ctx) =>
			withTicks(await mainOf(session, ctx), "send")!.submit(
				{ parts: ["stop that"], whenBusy: "steer", requestId: uuidv7() },
				ctx,
			),
		);
		await writeFile(file(`ran-${harness}`), "");
		await saysSoon(session, "heard: stop that");
		assert.ok(!answers(await viewOf(session)).some((one) => one.includes("Not said.")));
	}
});

it("loses no report that a harness refused in the middle of its turn", async () => {
	await startsAt("codex", "bypass");
	await startsAt("claude-code", "bypass");
	process.env.FAKE_ACP_STEERS = "refuses";
	try {
		await startsThree("codex");
	} finally {
		delete process.env.FAKE_ACP_STEERS;
	}
});

it("gives a report that waited after a restart of Pi", async () => {
	await startsAt("opencode", "bypass");
	await startsAt("claude-code", "bypass");
	const session = await on("opencode");
	await send(
		session,
		script([
			start("quick", "x"),
			{ hold: file("go") },
			start("later", script([{ hold: "/never" }])),
			{ hold: "/never" },
		]),
	);
	await eventually(async () => (await led()).length === 1);
	await quiet();
	await writeFile(file("go"), "");
	await eventually(async () => (await led()).length === 2);
	await quiet();
	const from = (await lines()).length;
	await restart();
	await eventually(async () =>
		(await lines())
			.slice(from)
			.some(({ text = "", texts = [] }) => [text, ...texts].join().includes('Written by another agent, "quick"')),
	);
});

it("lets Pi's agent do as its instructions say, word for word, for two at once", async () => {
	for (const one of ["codex", "claude-code"] as const) await startsAt(one, "bypass");
	const reader = await sessionOn([
		code(
			'return [await api("edgardo__harnesses__conversation"), (await describeNamespace("edgardo__harnesses__conversation")).instructions].join("\\n");',
		),
		"Read.",
	]);
	await send(reader, "go");
	await said(reader, "Read.");
	const all = JSON.stringify(await viewOf(reader));
	// The one line its list has of them is cut: that they can be subagents stands before the cut.
	assert.match(all, /edgardo__harnesses__conversation: Agent harnesses: [^\n]*Devin as subagents[^\n]*…/);
	const sample = /const \[row\] = await tools\.pi__providers.*?thinking: \\*"off\\*" \} \}\);/s.exec(all)?.[0];
	assert.ok(sample !== undefined, "the example stands in what the agent reads");
	const lines = sample.replace(/\\+n/g, "\n").replace(/\\+"/g, '"');
	const second = lines
		.split("\n")
		.at(-1)!
		.replace("codex-review", "claude-review")
		.replace('"codex"', '"claude-code"');
	const session = await sessionOn([
		code(`const task = "hello";\n${lines}\n${second}\nreturn "ok";`),
		"Started.",
		"Noted.",
		"Noted.",
	]);
	await send(session, "Let Codex do X and Claude Code review it");
	await eventually(async () => (await reports(session)).length === 2);
	assert.deepEqual(await told(session), [
		"claude-review answered: heard: hello",
		"codex-review answered: heard: hello",
	]);
});
