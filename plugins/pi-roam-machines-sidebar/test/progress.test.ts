// What a session's line says of its agents.
import assert from "node:assert/strict";
import { it } from "node:test";
import { doingOf, lasted, progressOf } from "../progress.ts";

const busy = (conversation: string, startedAt: number) => ({
	conversation,
	run: { kind: "busy", work: { startedAt, rounds: 2, step: { kind: "tools", names: ["read", "bash"] } } },
});

it("tells the main agent's work, else a subagent's, and how many work beside it", () => {
	const both = [busy("7", 50), busy("1", 10), { conversation: "8", run: { kind: "idle" } }];
	assert.deepEqual(progressOf(both, "1"), { doing: { kind: "command" }, startedAt: 10, rounds: 2, others: 1 });
	assert.equal(progressOf(both, "8")?.startedAt, 50);
	assert.equal(progressOf([{ conversation: "1", run: { kind: "idle" } }], "1"), undefined);
});

it("names a plugin's tool by its last words", () => {
	assert.deepEqual(doingOf({ kind: "tools", names: ["pi__vcs__tools__comment"] }), {
		kind: "using",
		tool: "tools comment",
	});
	assert.deepEqual(doingOf({ kind: "tools", names: [] }), { kind: "working" });
	assert.deepEqual(doingOf({ kind: "thinking" }), { kind: "thinking" });
});

it("says how long in two units at most", () => {
	assert.deepEqual([-5, 42_000, 185_000, 3_600_000, 3_900_000].map(lasted), ["0s", "42s", "3m", "1h", "1h 5m"]);
});
