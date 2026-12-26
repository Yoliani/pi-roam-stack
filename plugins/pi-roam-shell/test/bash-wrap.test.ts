// The wrapper around Pi's `bash` by itself, with a stand-in for Pi's tool: what it passes on, that a command starts once
// whatever fails, and what a move leaves behind.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { ToolExecutionApi, ToolRegistration } from "@earendil-works/pi-roam/v1/worker";
import { calls, movable } from "../bash-wrap.ts";

type Run = {
	readonly api: ToolExecutionApi;
	readonly context: typeof BACKGROUND_CONTEXT;
	settle: (value: unknown) => void;
	fail: (error: unknown) => void;
};
const setUp = (mayMove: () => boolean = () => true) => {
	const runs: Run[] = [];
	const printed: unknown[][] = [];
	const reported: unknown[] = [];
	const base = {
		name: "bash",
		description: "Pi's",
		parameters: {},
		execute: (_args: unknown, api: ToolExecutionApi, context: typeof BACKGROUND_CONTEXT) =>
			new Promise((settle, fail) => runs.push({ api, context, settle, fail })),
	} as unknown as ToolRegistration;
	const api = {
		taskId: "t1",
		conversationId: 1,
		caller: "model",
		output: (...chunk: unknown[]) => printed.push(chunk),
		diagnostic: () => {},
		retainedOutput: () => ({ text: "Pi's", truncated: false }),
	} as unknown as ToolExecutionApi;
	const tool = movable(base, mayMove, (error) => reported.push(error));
	const caller = new AbortController();
	const context = withAbortSignal(caller.signal, BACKGROUND_CONTEXT);
	const run = (own = api) => tool.execute({ command: "make" }, own, context);
	return { tool, base, api, run, runs, printed, reported, caller, context };
};
afterEach(() => {
	calls().all.clear();
	calls().changed = () => {};
});
const [only] = [() => [...calls().all.values()][0]!];

it("passes everything on as it came while nobody moves a call", async () => {
	const { tool, base, run, runs, printed } = setUp();
	assert.deepEqual({ ...tool, execute: 0 }, { ...base, execute: 0 });
	const answer = run();
	const chunks = [["a"], [new Uint8Array([0xc3])], ["b", { bytes: 3, newlines: 1, endsWithNewline: true }]];
	for (const chunk of chunks) (runs[0]!.api.output as (...all: unknown[]) => void)(...chunk);
	assert.deepEqual(
		printed.map((chunk) => chunk.filter((part) => part !== undefined)),
		chunks,
	);
	assert.deepEqual(runs[0]!.api.retainedOutput(), { text: "Pi's", truncated: false });
	const value = { structuredOutput: { exitCode: 3 }, isError: true };
	runs[0]!.settle(value);
	assert.equal(await answer, value);
	assert.equal(calls().all.size, 0);
	const failing = run();
	const error = new Error("Command timed out after 1 seconds");
	runs[1]!.fail(error);
	await assert.rejects(failing, (thrown) => thrown === error);
});

it("stops a command with its caller, for the same reason", async () => {
	const { run, runs, caller } = setUp();
	const answer = run();
	assert.equal(runs[0]!.context.abortSignal!.aborted, false);
	const reason = new Error("a person stopped it");
	caller.abort(reason);
	assert.equal(runs[0]!.context.abortSignal!.reason, reason);
	runs[0]!.fail(reason);
	await assert.rejects(answer, (thrown) => thrown === reason);
});

it("leaves the call to Pi alone, once, when something fails before it starts", async () => {
	const { run, runs, api, context, reported } = setUp(() => {
		throw new Error("no switch to read");
	});
	const answer = run();
	assert.equal(runs.length, 1);
	assert.ok(runs[0]!.api === api && runs[0]!.context === context, "Pi's own, nothing of the plugin's between");
	runs[0]!.settle("done");
	assert.equal(await answer, "done");
	assert.equal(reported.length, 1);
	const broken = setUp();
	const answered = broken.run(
		new Proxy(broken.api, {
			ownKeys: () => {
				throw new Error("can't be copied");
			},
		}),
	);
	assert.equal(broken.runs.length, 1);
	broken.runs[0]!.settle("done");
	assert.equal(await answered, "done");
	assert.equal(broken.reported.length, 1);
});

it("never starts a command again when telling of it fails, and lets it end as it ends", async () => {
	const { run, runs, reported } = setUp();
	calls().changed = () => {
		throw new Error("nobody listens");
	};
	const answer = run();
	runs[0]!.api.output("still fine");
	runs[0]!.settle("done");
	assert.equal(await answer, "done");
	assert.equal(runs.length, 1);
	assert.ok(reported.length > 0);
});

it("isn't in the way with the switch off, nor for a script, which needs an exit code", async () => {
	let isOn = false;
	const { run, runs, api } = setUp(() => isOn);
	void run();
	assert.ok(runs[0]!.api === api);
	isOn = true;
	void run();
	assert.ok(runs[1]!.api !== api);
	const nested = { ...api, caller: "tools" } as ToolExecutionApi;
	void run(nested);
	assert.ok(runs[2]!.api === nested);
});

it("answers a moved call at once, and keeps what comes after away from it", async () => {
	const { run, runs, printed, caller } = setUp();
	const answer = run();
	runs[0]!.api.output("before\n");
	const call = only();
	assert.equal(call.move("bash_1"), true);
	assert.equal(call.move("bash_2"), false, "once");
	const { output, structuredOutput } = (await answer) as { output: { text: string }[]; structuredOutput: object };
	assert.match(output[0]!.text, /^before\n\n\nA person moved this command to the background as bash_1/);
	assert.deepEqual(structuredOutput, { output: "before\n", truncated: false, exitCode: -1, movedTo: "bash_1" });
	runs[0]!.api.output("after\n");
	assert.equal(printed.length, 1);
	assert.deepEqual(runs[0]!.api.retainedOutput(), { text: "before\nafter\n", truncated: true });
	// Its caller's end is no longer its own; a stop is.
	caller.abort(new Error("the call is over"));
	assert.equal(runs[0]!.context.abortSignal!.aborted, false);
	call.stop();
	assert.equal(runs[0]!.context.abortSignal!.aborted, true);
	runs[0]!.settle({ structuredOutput: { exitCode: 0 } });
	await new Promise((done) => setTimeout(done, 5));
	assert.deepEqual(call.ending, { exit: "0", note: "" });
	assert.equal(calls().all.size, 1, "it stays until its end was told");
});

it("can't move one that is over or was stopped", async () => {
	const { run, runs, caller } = setUp();
	const answer = run();
	const call = only();
	runs[0]!.settle("done");
	await answer;
	assert.equal(call.move("bash_1"), false);
	void run()?.catch?.(() => undefined);
	const second = only();
	caller.abort(new Error("stopped"));
	assert.equal(second.move("bash_1"), false);
});
