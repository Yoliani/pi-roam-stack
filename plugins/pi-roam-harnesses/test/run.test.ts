// A conversation's run against a scripted ACP agent (`fake-acp.mjs`): turns, questions, Stop, resume and load, and
// failures, for each harness's command variable.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { commandOf } from "../acp/acp.ts";
import { type Launch, launchHere, withLoginPath } from "../acp/launch.ts";
import { ConversationRun, resting, type Saved } from "../acp/run.ts";
import { CONVERSATION_IDS, commandVariable, HARNESSES, type HarnessId } from "../harnesses.ts";

const FAKE = fileURLToPath(new URL("fake-acp.mjs", import.meta.url));
chmodSync(FAKE, 0o755);
const VARIABLES = ["FAKE_ACP_LOG", "FAKE_ACP_CAPS", "FAKE_ACP_LOST", "FAKE_ACP_SIGNED_OUT"];

let folder: string;
let runs: ConversationRun[];
let kept: Saved[];

beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), "harnesses-test-"));
	runs = [];
	kept = [];
	for (const id of CONVERSATION_IDS) process.env[commandVariable(id)] = FAKE;
	process.env.FAKE_ACP_LOG = join(folder, "log");
});
afterEach(() => {
	for (const run of runs) run.close();
	for (const name of [...VARIABLES, ...CONVERSATION_IDS.map(commandVariable)]) delete process.env[name];
	rmSync(folder, { recursive: true, force: true });
});

function start(saved: Partial<Saved> = {}): ConversationRun {
	const whole: Saved = {
		harness: "claude-code",
		folder,
		session: "",
		turn: 0,
		error: "",
		entries: [],
		settings: [],
		chosen: {},
		...saved,
	};
	const run = new ConversationRun(whole, { changed: () => {}, keep: (next) => kept.push(next) });
	runs.push(run);
	return run;
}

/** The methods the fake agent was sent. */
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

it("starts each harness by its own command line, or the one its variable names", () => {
	for (const name of CONVERSATION_IDS.map(commandVariable)) delete process.env[name];
	assert.deepEqual(commandOf("opencode"), ["opencode", "acp"]);
	assert.deepEqual(commandOf("antigravity"), ["agy", "acp"]);
	assert.match(commandOf("claude-code").join(" "), /^npx -y @agentclientprotocol\/claude-agent-acp@/);
	assert.match(commandOf("codex").join(" "), /^npx -y @agentclientprotocol\/codex-acp@/);
	process.env.PI_HARNESS_CLAUDE_CODE_COMMAND = " my-claude  --acp ";
	assert.deepEqual(commandOf("claude-code"), ["my-claude", "--acp"]);
});

for (const harness of CONVERSATION_IDS) {
	it(`runs a turn with ${HARNESSES[harness].title}: chunks join, the session and lines are kept`, async () => {
		const run = start({ harness });
		await run.prompt("hi").done;
		assert.deepEqual(run.now.entries, [
			{ kind: "user", text: "hi" },
			{ kind: "thought", text: "hm" },
			{ kind: "agent", text: "Hello" },
		]);
		assert.deepEqual([run.now.harness, run.now.status, run.now.turn, run.now.error], [harness, "idle", 1, ""]);
		assert.equal(kept.at(-1)?.session, "s1");
		await run.prompt("again").done;
		assert.deepEqual(sent(), ["initialize", "session/new", "session/prompt", "session/prompt"]);
	});
}

it("writes every harness's tool calls in our words: kind, state and what it was asked", async () => {
	const run = start();
	await run.prompt("tool").done;
	assert.deepEqual(run.now.entries.slice(1), [
		{
			kind: "tool",
			call: "t1",
			title: "Run tests",
			tool: "execute",
			status: "done",
			output: "ok",
			input: '{\n  "command": "npm test"\n}',
		},
		{ kind: "tool", call: "t2", title: "Odd tool", tool: "other", status: "error", output: "" },
	]);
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

it("shows a file change it asks about, though the question itself names only the file", async () => {
	const run = start({ harness: "codex" });
	const { done } = run.prompt("ask edit");
	await waitFor(run, () => run.now.status === "waiting");
	const [question] = run.now.permissions;
	assert.equal(question!.detail, "/work/a.ts\n- one\n- two\n+ one\n+ 2");
	run.answer(question!.id, "allow");
	await done;
	const edit = run.now.entries.find((entry) => entry.kind === "tool");
	assert.match(edit?.kind === "tool" ? edit.output : "", /\+ 2/);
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

it("ends the calls a stopped turn left open", async () => {
	const run = start();
	const { done } = run.prompt("hang in a tool");
	await waitFor(run, () => run.now.entries.at(-1)?.kind === "tool");
	run.stop();
	await done;
	const call = run.now.entries.find((entry) => entry.kind === "tool");
	assert.equal(call?.kind === "tool" && call.status, "cancelled");
});

it("keeps what a turn said while it runs, and says after a restart that it was cut", async () => {
	const run = start();
	void run.prompt("hang in a tool");
	await waitFor(run, () => kept.at(-1)?.entries.at(-1)?.kind === "tool");
	assert.equal(run.now.error, "");
	run.close();
	const stored = kept.at(-1)!;
	assert.ok(stored.entries.some((entry) => entry.kind === "agent" && entry.text === "on it"));
	for (const now of [resting(stored), start(stored).now]) {
		assert.match(now.error, /cut/);
		assert.deepEqual(
			now.entries.flatMap((entry) => (entry.kind === "tool" ? [entry.status] : [])),
			["cancelled"],
		);
	}
	const next = start(stored);
	await next.prompt("hi").done;
	assert.equal(next.now.error, "");
	assert.equal(kept.at(-1)?.error, "");
});

const isThere = (pid: number) => {
	try {
		return process.kill(pid, 0);
	} catch {
		return false;
	}
};

it("leaves no process behind when the harness's own child outlives its wrapper", async () => {
	const pid = join(folder, "pid");
	const stubborn = join(folder, "stubborn.mjs");
	writeFileSync(
		stubborn,
		`import { writeFileSync } from "node:fs";
process.on("SIGTERM", () => {});
writeFileSync(${JSON.stringify(pid)}, String(process.pid));
setInterval(() => {}, 1_000);`,
	);
	const wrapper = join(folder, "wrapper");
	// As npx: the harness is a child, not the program itself.
	writeFileSync(wrapper, `#!/bin/sh\n"${process.execPath}" "${stubborn}"\nexit 0\n`);
	chmodSync(wrapper, 0o755);
	const pipe = await launchHere([wrapper], folder, { stdout: () => {}, stderr: () => {} });
	const until = Date.now() + 5_000;
	while (!existsSync(pid) || readFileSync(pid, "utf8") === "") {
		assert.ok(Date.now() < until);
		await new Promise((resolve) => setTimeout(resolve, 20));
	}
	const child = Number(readFileSync(pid, "utf8"));
	try {
		pipe.close();
		await Promise.race([pipe.exited, new Promise((resolve) => setTimeout(resolve, 8_000))]);
		// Killed, it may stand in the system's list for a moment more.
		const gone = Date.now() + 2_000;
		while (isThere(child) && Date.now() < gone) await new Promise((resolve) => setTimeout(resolve, 20));
		assert.throws(() => process.kill(child, 0), { code: "ESRCH" });
	} finally {
		try {
			process.kill(child, "SIGKILL");
		} catch {
			// It ended, as it should.
		}
	}
});

it("resumes a stored session, and starts afresh, saying so, when the harness lost it", async () => {
	await start({ session: "s1" }).prompt("hi").done;
	assert.deepEqual(sent(), ["initialize", "session/resume", "session/prompt"]);
	process.env.FAKE_ACP_LOST = "1";
	const lost = start({ harness: "codex", session: "gone" });
	await lost.prompt("hi").done;
	assert.equal(lost.now.error, "");
	assert.ok(
		lost.now.entries.some(
			({ kind, text }: { kind: string; text?: string }) => kind === "notice" && /Codex/.test(text ?? ""),
		),
	);
	assert.equal(kept.at(-1)?.session, "s1");
});

it("loads a session when the harness can't resume, without showing its history twice", async () => {
	process.env.FAKE_ACP_CAPS = "load";
	const run = start({ harness: "opencode", session: "s1", entries: [{ kind: "user", text: "old question" }] });
	await run.prompt("hi").done;
	assert.deepEqual(sent(), ["initialize", "session/load", "session/prompt"]);
	assert.deepEqual(
		run.now.entries.map(({ kind }) => kind),
		["user", "user", "thought", "agent"],
	);
});

it("starts afresh, saying so, when the harness can neither resume nor load", async () => {
	process.env.FAKE_ACP_CAPS = "none";
	const run = start({ session: "s1" });
	await run.prompt("hi").done;
	assert.deepEqual(sent(), ["initialize", "session/new", "session/prompt"]);
	assert.ok(run.now.entries.some(({ kind }) => kind === "notice"));
});

it("sets the chosen model at the start and when changed, refusing one not offered", async () => {
	const run = start({ chosen: { model: "carbon" } });
	await run.prompt("hi").done;
	assert.equal(run.now.settings[0]?.value, "carbon");
	assert.equal(await run.configure("model", "neon"), true);
	assert.equal(run.now.settings[0]?.value, "neon");
	assert.equal(await run.configure("model", "nope"), false);
});

it("says why a turn failed, in the harness's words and with what to do, and works again after", async () => {
	const run = start();
	await run.prompt("crash").done;
	assert.match(run.now.error, /^Claude Code ended \(exit 3\)/);
	await run.prompt("refuse").done;
	assert.equal(run.now.error, "Internal error: model not allowed");
	await run.prompt("hi").done;
	assert.equal(run.now.error, "");

	process.env.FAKE_ACP_SIGNED_OUT = "1";
	const signedOut = start({ harness: "codex" });
	await signedOut.prompt("hi").done;
	assert.match(signedOut.now.error, /codex login/);

	const missing: HarnessId = "opencode";
	process.env[commandVariable(missing)] = join(folder, "missing");
	const notThere = start({ harness: missing });
	await notThere.prompt("hi").done;
	assert.match(notThere.now.error, /OpenCode couldn't start: .* isn't installed/);
});

it("runs through another machine's launch: found by the login shell's PATH, or said not to be installed", async () => {
	const elsewhere: Launch = async (argv, _cwd, output) => ({
		...(await launchHere(withLoginPath(argv), folder, output)),
		folder,
	});
	const run = start({ machine: "vps", folder: "~" });
	await run.prompt("hi", elsewhere).done;
	assert.deepEqual(
		[run.now.machine, run.now.error, run.now.entries.at(-1)],
		["vps", "", { kind: "agent", text: "Hello" }],
	);
	// The harness is told the full path, never `~`.
	assert.match(readFileSync(join(folder, "log"), "utf8"), new RegExp(`"cwd":"${folder}"`));
	process.env[commandVariable("opencode")] = "no-such-harness acp";
	const missing = start({ harness: "opencode", machine: "vps" });
	await missing.prompt("hi", elsewhere).done;
	assert.match(missing.now.error, /OpenCode couldn't start: .* isn't installed/);
});
