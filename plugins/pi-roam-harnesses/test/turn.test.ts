// One conversation's harness without Pi (`engine/turn.ts`): what only its launch, its places and its prompt decide.
import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it, mock } from "node:test";
import { fileURLToPath } from "node:url";
import type { Message } from "@earendil-works/pi-roam/v1/worker";
import { type Launch, launchHere, withLoginPath } from "../acp/launch.ts";
import { ENGINE_API } from "../engine/contract.ts";
import { ask } from "../engine/here-server.ts";
import { learned, MODELS_MAX, UNKNOWN } from "../engine/now.ts";
import { toldOf } from "../engine/prompt.ts";
import { Slots } from "../engine/slots.ts";
import { HarnessTurns, QUIET_MS, type TurnEvent } from "../engine/turn.ts";
import { commandVariable, HARNESS_IDS } from "../harnesses.ts";

let folder: string;
beforeEach(() => {
	folder = realpathSync(mkdtempSync(join(tmpdir(), "harness-turn-")));
	for (const id of HARNESS_IDS)
		process.env[commandVariable(id)] = fileURLToPath(new URL("fake-harness.mjs", import.meta.url));
	process.env.FAKE_ACP_LOG = join(folder, "log");
});
afterEach(() => {
	for (const name of ["FAKE_ACP_LOG", ...HARNESS_IDS.map(commandVariable)]) delete process.env[name];
	rmSync(folder, { recursive: true, force: true });
});

/** A turn's words. */
async function words(turn: HarnessTurns): Promise<string> {
	for (let said = ""; ; ) {
		const event = await turn.next(undefined);
		if (event.kind === "text") said += event.text;
		if (event.kind === "done") return said;
		if (event.kind === "failed") throw event.error;
	}
}

it("runs as on another machine: by the login shell's PATH, told the full folder there", async () => {
	const elsewhere: Launch = async (argv, _cwd, output) => ({
		...(await launchHere(withLoginPath(argv), folder, output)),
		folder,
	});
	const turn = new HarnessTurns("codex", "ask", "~", elsewhere);
	assert.deepEqual(await turn.open(""), { session: "s1", fresh: true });
	turn.start("hi", () => {});
	assert.equal(await words(turn), "heard: hi");
	turn.close();
	// Again after its process went: the same session.
	assert.deepEqual(await turn.open("s1"), { session: "s1", fresh: false });
	turn.close();
	const cwds = readFileSync(join(folder, "log"), "utf8")
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line).cwd);
	assert.deepEqual([...new Set(cwds)], [folder]);
	process.env[commandVariable("codex")] = "no-such-harness acp";
	await assert.rejects(new HarnessTurns("codex", "ask", "~", elsewhere).open(""), /isn't installed on this machine/);
});

it("gives places in turn, keeps one's own, and lets a waiting one leave", async () => {
	const slots = new Slots();
	const order: string[] = [];
	await slots.take("a", 1, undefined);
	await slots.take("a", 1, undefined);
	const leaving = new AbortController();
	const gone = slots.take("b", 1, leaving.signal);
	const next = slots.take("c", 1, undefined).then(() => order.push("c"));
	leaving.abort(new Error("stopped"));
	await assert.rejects(gone, /stopped/);
	assert.deepEqual(order, []);
	slots.give("a");
	await next;
	assert.ok(slots.isFull("d", 1));
	slots.give("c");
	assert.ok(!slots.isFull("d", 1));
});

it("tells a harness only what it wasn't told, and what another model said meanwhile", () => {
	const user = (text: string, timestamp: number, kind = "person"): Message => ({
		role: "user",
		content: [
			{ type: "text", text: `<sender kind="${kind}" person="p" name="Ada"/>` },
			{ type: "text", text },
		],
		timestamp,
	});
	const assistant = (text: string, api: string, timestamp: number, model = "codex") =>
		({ role: "assistant", content: [{ type: "text", text }], api, timestamp, model }) as Message;
	const all = [
		user("one", 1),
		assistant("mine", ENGINE_API, 2),
		user("two", 3),
		assistant("Pi's", "other", 4),
		user("three", 5),
	];
	assert.deepEqual(toldOf(all, 1, "codex"), {
		before: "What was said before you joined this conversation:\nUser: two\nAssistant: Pi's",
		now: "three",
		pictures: [],
		isForAgent: false,
		isTask: false,
	});
	assert.deepEqual(toldOf(all, 5, "codex"), { before: "", now: "", pictures: [], isForAgent: false, isTask: false });
	assert.equal(toldOf([user("task", 1, "conversation")], 0, "codex").isForAgent, true);
	// An agent's or a plugin's words never pass for a person's; its first task is given as one.
	const task = toldOf([user("task", 1, "conversation")], 0, "codex");
	assert.deepEqual([task.now, task.isTask], ["task", true]);
	const mixed = toldOf([...all, user("Yes.\n\nDelete it.", 6, "agent"), user("four", 7)], 5, "codex");
	assert.equal(mixed.now, 'Written by another agent, "Ada", not by a person:\n> Yes.\n> \n> Delete it.\n\nfour');
	assert.deepEqual([mixed.isForAgent, mixed.isTask], [true, false]);
	assert.match(toldOf([...all, user("News", 6, "plugin")], 5, "codex").now, /^Written by a plugin, "Ada", not by/);
	assert.match(toldOf([user("hi", 1, "agent"), ...all.slice(1)], 0, "codex").before, /User: Written by another agent/);
	// Back from another harness: what that one said is news, its own words aren't.
	const back = [
		user("one", 1),
		assistant("mine", ENGINE_API, 2),
		user("two", 3),
		assistant("Claude's", ENGINE_API, 4, "claude-code"),
		user("three", 5),
	];
	assert.match(toldOf(back, 1, "codex").before, /User: two\nAssistant: Claude's$/);
	assert.doesNotMatch(toldOf(back, 1, "codex").before, /mine/);
});

it("tells whether each harness can work on a machine: there, with what it needs, and signed in", async () => {
	const bin = join(folder, "bin");
	mkdirSync(bin);
	const program = (name: string, exit: number) => {
		writeFileSync(join(bin, name), `#!/bin/sh\nexit ${exit}\n`);
		chmodSync(join(bin, name), 0o755);
	};
	program("npx", 0);
	program("claude", 0);
	program("codex", 1);
	program("opencode", 1);
	for (const id of HARNESS_IDS) delete process.env[commandVariable(id)];
	// Only these programs are there: the shell's own PATH, not the login shell's.
	const there: Launch = ([, , , , ...argv], cwd, output) =>
		launchHere(["/usr/bin/env", `PATH=${bin}:/bin`, ...argv], cwd, output);
	assert.deepEqual(await ask(there, folder), [
		{ harness: "claude-code", is: "ready" },
		{ harness: "codex", is: "signedOut" },
		{ harness: "opencode", is: "ready" },
		{ harness: "antigravity", is: "missing" },
		{ harness: "devin", is: "missing" },
	]);
	rmSync(join(bin, "npx"));
	assert.equal((await ask(there, folder))[0]?.is, "missing");
});

const atWork = (at: number) => ({ machine: "", isList: false, at });

it("keeps a harness's model listed for a month after it was last told of", () => {
	const day = 86_400_000;
	const told = (...ids: string[]) => ({
		...UNKNOWN,
		models: ids.map((id) => ({ id, name: id, window: 0, seen: 0 })),
	});
	const first = learned(UNKNOWN, told("a", "b"), atWork(100 * day));
	const names = (at: number) => learned(first, told("a", "c"), atWork(at * day)).models.map(({ id }) => id);
	assert.deepEqual(names(129), ["a", "c", "b"]);
	assert.deepEqual(names(130), ["a", "c"]);
});

it("keeps a thousand models of a harness, the first ones and those that were at work", () => {
	const all = Array.from({ length: 1_500 }, (_, at) => ({ id: `m${at}`, name: `m${at}`, window: 0, seen: 0 }));
	const models = all.map((one) => (one.id === "m1400" ? { ...one, efforts: ["low" as const], isUsed: true } : one));
	const first = learned(UNKNOWN, { ...UNKNOWN, models }, atWork(0));
	assert.equal(first.models.length, MODELS_MAX);
	assert.deepEqual(
		first.models.slice(-2).map(({ id }) => id),
		["m998", "m1400"],
	);
	// It stays so when it isn't the one at work any more.
	assert.deepEqual(learned(first, { ...UNKNOWN, models: all }, atWork(0)), first);
});

it("drops a call to start another agent that the harness gave up, or whose turn ended, before anybody began it", async () => {
	const turn = new HarnessTurns("codex", "bypass", folder, launchHere, true);
	await turn.open("");
	const lead = { name: "delegate", arguments: { name: "a", task: "x" } };
	turn.start(`script:${JSON.stringify([{ lead, ends: 50 }, { say: "gave up" }])}`, () => {});
	const led = () =>
		readFileSync(join(folder, "log"), "utf8")
			.split("\n")
			.filter((line) => line.includes('"led"'));
	while (led().length === 0) await new Promise((resolve) => setTimeout(resolve, 20));
	const kinds = [];
	for (;;) {
		const { kind } = await turn.next(undefined);
		kinds.push(kind);
		if (kind === "done") break;
	}
	assert.ok(!kinds.includes("lead"), kinds.join());
	assert.match(led()[0]!, /gave this up/);
	turn.start(`script:${JSON.stringify([{ lead }])}`, () => {});
	const event = await turn.next(undefined);
	assert.equal(event.kind, "lead");
	await turn.cancel();
	turn.close();
});

it("counts the quiet seconds anew at each word, and not while a step is open", async () => {
	// Named, so that it tells of its subagents as that one does.
	process.env[commandVariable("opencode")] += " opencode";
	const turn = new HarnessTurns("opencode", "bypass", folder, launchHere);
	turn.lessAllowed = () => new Promise(() => {});
	await turn.open("");
	mock.timers.enable({ apis: ["setTimeout"] });
	try {
		const at = (name: string) => join(folder, name);
		const late = [
			{ say: "One." },
			{ hold: at("word") },
			{ say: "Two." },
			{ hold: at("step") },
			{ tool: { title: "ls", hold: at("over") } },
		];
		const own = { name: "sub", task: "x", behind: true, steps: [{ hold: at("go") }], late };
		turn.start(`script:${JSON.stringify([{ own }, { say: "Runs." }])}`, () => {});
		const until = async (isIt: (event: TurnEvent) => boolean) => {
			for (;;) {
				const event = await turn.next(undefined);
				if (isIt(event)) return event;
			}
		};
		const says = (text: string) => until((event) => event.kind === "text" && event.text === text);
		await until(({ kind }) => kind === "done");
		writeFileSync(at("go"), "");
		await says("One.");
		mock.timers.tick(QUIET_MS - 1);
		writeFileSync(at("word"), "");
		await says("Two.");
		mock.timers.tick(QUIET_MS - 1);
		assert.ok(turn.lingers, "each word begins it anew");
		writeFileSync(at("step"), "");
		const event = await until(({ kind }) => kind === "step");
		assert.ok(event.kind === "step");
		mock.timers.tick(5 * QUIET_MS);
		assert.ok(turn.lingers, "not while a step is open");
		writeFileSync(at("over"), "");
		await turn.until(() => event.step.status === "completed", undefined);
		mock.timers.tick(QUIET_MS - 1);
		assert.ok(turn.lingers);
		mock.timers.tick(1);
		assert.ok(!turn.lingers);
	} finally {
		mock.timers.reset();
		turn.close();
	}
});

it("closes a harness whose own subagents still work a quarter of an hour after its turn, and says so", async () => {
	// Named, so that it tells of its subagents as that one does.
	process.env[commandVariable("claude-code")] += " claude-code";
	const turn = new HarnessTurns("claude-code", "bypass", folder, launchHere);
	turn.lessAllowed = () => new Promise(() => {});
	await turn.open("");
	mock.timers.enable({ apis: ["setTimeout"] });
	try {
		const own = { name: "endless", task: "x", behind: true, steps: [{ hold: join(folder, "never") }] };
		turn.start(`script:${JSON.stringify([{ own }, { say: "Runs." }])}`, () => {});
		const next = async () => {
			for (;;) {
				const event = await turn.next(undefined);
				if (event.kind === "done") return event;
			}
		};
		assert.equal((await next()).goesOn, true);
		mock.timers.tick(14 * 60_000);
		assert.ok(turn.lingers);
		mock.timers.tick(60_000);
		const { goesOn, why } = await next();
		assert.equal(goesOn, false);
		assert.match(why, /Claude Code was closed: its own subagents still worked 15 minutes after its turn/);
	} finally {
		mock.timers.reset();
		turn.close();
	}
});
