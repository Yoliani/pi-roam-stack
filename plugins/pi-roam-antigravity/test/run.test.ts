// A conversation's run against a scripted `agy acp` (`fake-agy.mjs`): turns, questions, Stop, resume and failures.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { ConversationRun, type Saved } from "../agy/run.ts";

let folder: string;
let runs: ConversationRun[];
let kept: Saved[];

beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), "antigravity-test-"));
	runs = [];
	kept = [];
	process.env.PI_ANTIGRAVITY_COMMAND = fileURLToPath(new URL("fake-agy.mjs", import.meta.url));
	process.env.FAKE_AGY_LOG = join(folder, "log");
});
afterEach(() => {
	for (const run of runs) run.close();
	for (const name of ["PI_ANTIGRAVITY_COMMAND", "FAKE_AGY_LOG", "FAKE_AGY_LOST", "FAKE_AGY_SIGNED_OUT"])
		delete process.env[name];
	rmSync(folder, { recursive: true, force: true });
});

function start(saved: Partial<Saved> = {}): ConversationRun {
	const whole = { folder, session: "", turn: 0, error: "", entries: [], settings: [], chosen: {}, ...saved };
	const run = new ConversationRun(whole, { changed: () => {}, keep: (next) => kept.push(next) });
	runs.push(run);
	return run;
}

/** The methods the fake `agy` was sent. */
const sent = () =>
	readFileSync(join(folder, "log"), "utf8")
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line).method);

async function waitFor(run: ConversationRun, done: () => boolean): Promise<void> {
	const until = Date.now() + 5_000;
	while (!done()) {
		if (Date.now() > until) throw new Error(`still ${JSON.stringify(run.now)}`);
		await new Promise((resolve) => setTimeout(resolve, 5));
	}
}

it("runs a turn: chunks join, the session and lines are kept, the process serves the next turn", async () => {
	const run = start();
	await run.prompt("hi").done;
	assert.deepEqual(run.now.entries, [
		{ kind: "user", text: "hi" },
		{ kind: "thought", text: "hm" },
		{ kind: "agent", text: "Hello" },
	]);
	assert.deepEqual([run.now.status, run.now.turn, run.now.error], ["idle", 1, ""]);
	assert.equal(kept.at(-1)?.session, "s1");
	await run.prompt("again").done;
	assert.deepEqual(sent(), ["initialize", "session/new", "session/prompt", "session/prompt"]);
});

it("asks a person, whole, and passes on the option they chose", async () => {
	const run = start();
	const { done } = run.prompt("ask");
	await waitFor(run, () => run.now.status === "waiting");
	const [question] = run.now.permissions;
	assert.match(question!.detail, /rm -rf build/);
	assert.equal(run.answer(question!.id, "made-up"), false);
	assert.equal(run.answer(question!.id, "deny"), true);
	assert.equal(run.answer(question!.id, "allow"), false);
	await done;
	assert.deepEqual(run.now.entries.at(-1), { kind: "agent", text: "deny" });
});

it("offers no Allow for a call too long to show whole", async () => {
	const run = start();
	void run.prompt("ask long");
	await waitFor(run, () => run.now.status === "waiting");
	assert.deepEqual(
		run.now.permissions[0]!.options.map(({ id }) => id),
		["deny"],
	);
});

it("stops a running turn, and one waiting for a person", async () => {
	const run = start();
	const hanging = run.prompt("hang");
	await waitFor(run, () => run.now.entries.at(-1)?.kind === "agent");
	run.stop();
	await hanging.done;
	assert.deepEqual([run.now.status, run.now.error], ["idle", ""]);
	const asking = run.prompt("ask");
	await waitFor(run, () => run.now.status === "waiting");
	run.stop();
	await asking.done;
	assert.deepEqual([run.now.status, run.now.permissions], ["idle", []]);
});

it("resumes a stored session, and starts afresh, saying so, when agy lost it", async () => {
	await start({ session: "s1" }).prompt("hi").done;
	assert.deepEqual(sent(), ["initialize", "session/resume", "session/prompt"]);
	process.env.FAKE_AGY_LOST = "1";
	const lost = start({ session: "gone" });
	await lost.prompt("hi").done;
	assert.equal(lost.now.error, "");
	assert.ok(lost.now.entries.some(({ kind }) => kind === "notice"));
	assert.equal(kept.at(-1)?.session, "s1");
});

it("sets the chosen model at the start and when changed, refusing one not offered", async () => {
	const run = start({ chosen: { model: "carbon" } });
	await run.prompt("hi").done;
	assert.equal(run.now.settings[0]?.value, "carbon");
	assert.equal(await run.configure("model", "neon"), true);
	assert.equal(run.now.settings[0]?.value, "neon");
	assert.equal(await run.configure("model", "nope"), false);
});

it("says why a turn failed, and works again after", async () => {
	const run = start();
	await run.prompt("crash").done;
	assert.match(run.now.error, /ended \(exit 3\)/);
	await run.prompt("hi").done;
	assert.equal(run.now.error, "");

	process.env.FAKE_AGY_SIGNED_OUT = "1";
	const signedOut = start();
	await signedOut.prompt("hi").done;
	assert.match(signedOut.now.error, /agy login/);

	process.env.PI_ANTIGRAVITY_COMMAND = join(folder, "missing");
	const missing = start();
	await missing.prompt("hi").done;
	assert.match(missing.now.error, /isn't installed/);
});
