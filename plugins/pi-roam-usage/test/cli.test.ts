// The conversation with each CLI, against stand-ins, and what is kept of the answers.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { READERS, UsageError } from "../cli.ts";
import { AGENTS, type AgentId } from "../contract.ts";
import type { Limits } from "../parse.ts";
import { Readings } from "../readings.ts";
import { fakeClis } from "./fake-clis.ts";

let folder: string;
before(async () => {
	folder = await fakeClis(await mkdtemp(join(tmpdir(), "usage-")));
});
after(() => rm(folder, { recursive: true, force: true }));

const read = (agent: AgentId, mode: string, timeoutMs = 20_000) =>
	READERS[agent]({ env: { PATH: folder, FAKE_USAGE: mode }, timeoutMs });
const problem = (agent: AgentId, mode: string, timeoutMs?: number) =>
	read(agent, mode, timeoutMs).then(
		() => assert.fail("read"),
		(error: unknown) => (error instanceof UsageError ? error.problem.kind : assert.fail(String(error))),
	);

describe("asking a CLI", () => {
	it("reads every agent's limits", async () => {
		const used = await Promise.all(
			AGENTS.map(async (agent) => (await read(agent, "ok")).windows.map((window) => Math.round(window.used))),
		);
		assert.deepEqual(used, [
			[92, 78, 0],
			[12, 40],
			[0, 62, 0, 7],
		]);
	});

	it("says why it could not", async () => {
		for (const agent of AGENTS) assert.equal(await problem(agent, "signed-out"), "signed-out");
		assert.equal(await problem("claude", "api-key"), "no-limits");
		assert.equal(await problem("claude", "old"), "outdated");
		assert.equal(await problem("antigravity", "old"), "outdated");
		assert.equal(await problem("codex", "crash"), "failed");
	});

	it("gives up on one that hangs", async () => {
		for (const agent of AGENTS) assert.equal(await problem(agent, "hang", 300), "failed");
	});
});

describe("keeping readings", () => {
	const good: Limits = { plan: "max", windows: [{ id: "session", kind: "session", used: 10 }] };
	const readings = (answers: (Limits | UsageError)[], clock: { now: number }) => {
		const calls = { count: 0 };
		const reader = async () => {
			const answer = answers[calls.count++];
			if (answer === undefined || answer instanceof UsageError) throw answer;
			return answer;
		};
		return { calls, kept: new Readings({ claude: reader, codex: reader, antigravity: reader }, () => clock.now) };
	};

	it("asks once for callers together, and again once the reading is too old", async () => {
		const clock = { now: 1000 };
		const { calls, kept } = readings([good, good], clock);
		await Promise.all([kept.read("claude", 0), kept.read("claude", 0)]);
		clock.now += 500;
		await kept.read("claude", 1000);
		assert.equal(calls.count, 1);
		await kept.read("claude", 100);
		assert.equal(calls.count, 2);
	});

	it("keeps the last good limits through a failure, not through a sign-out", async () => {
		const clock = { now: 1000 };
		const { kept } = readings([good, new UsageError("failed", "boom"), new UsageError("signed-out")], clock);
		await kept.read("claude", 0);
		clock.now = 5000;
		const failed = await kept.read("claude", 0);
		assert.deepEqual([failed.windows, failed.readAt, failed.problem?.kind], [good.windows, 1000, "failed"]);
		const out = await kept.read("claude", 0);
		assert.deepEqual([out.windows, out.problem?.kind], [[], "signed-out"]);
	});
});
