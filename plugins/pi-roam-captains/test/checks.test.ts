// A session's checks on a real server with real workers: what stands under its report, who may ask for them, and that
// asking changes nothing.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type SessionId,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { CrewKindV10, type ProofAnswer, SessionProof } from "../contract.ts";
import { PROOF_HEAD } from "../proof.ts";
import { eventually, onCrew, type TestPi, testPi } from "./pi.ts";

let pi: TestPi;
let captain: WorkspaceId;
let chat: SessionId;

beforeEach(async () => {
	pi = await testPi();
	captain = await pi.makeCaptain("Web", {
		location: pi.at(),
		model: await pi.model("Captain", Array(9).fill("Noted.")),
	});
	chat = await eventually("the captain's chat", async () => (await pi.summaryOf(captain))?.session);
});
afterEach(() => pi.close());

const agentOf = (session: SessionId) => ({ kind: "worker", session }) as const;
const proofOf = (session: SessionId, as = chat): Promise<ProofAnswer> =>
	onCrew(pi, agentOf(as), as, (crew, ctx) => withTicks(crew, "work")!.proof({ session }, ctx));
const linesFor = (who: Parameters<typeof onCrew>[1], from: WorkspaceId = captain) =>
	onCrew(pi, who, from, (crew, ctx) => withTicks(crew, "read")!.checks({}, ctx));
const say = (session: SessionId, text: string) =>
	pi.asServer(async (ctx) => {
		const author = { kind: "person", person: pi.owner.person, name: "Ana" } as const;
		await (await ctx.get(SessionControl, { session })).send({ text, author, requestId: text }, ctx);
	});
const factsOf = (session: SessionId) =>
	pi.asServer(async (ctx) => (await (await ctx.get(Things, {})).factsOf({ rows: [session] }, ctx))[0]);
/** The captain's chat once a report with `words` reached it. */
const reported = (words: string) =>
	eventually(words, async () => {
		const text = await pi.transcript(chat);
		return text.includes(words) && text;
	});
const bash = (command: string) => callAnswer("bash", { command });
const script = (command: string) =>
	callAnswer("codemode", { code: `return await tools.bash(${JSON.stringify({ command })})` });
/** A script of a project that ends with `exit`. */
const make = (name: string, exit: number) => bash(`printf 'exit ${exit}' > ${name}`);
const member = async (name: string, answers: string[], place = captain) =>
	pi.makeSession(place, name, { model: await pi.model(name, answers), location: pi.at() });

it("puts under a report what really ran, and never the output or a key", async () => {
	const session = await member("Fixer", [
		make("check.sh", 0),
		make("test.sh", 3),
		script("API_TOKEN=abc-secret bash check.sh && echo OUTPUT-WORDS"),
		bash("bash test.sh"),
		callAnswer("write", { path: "a.ts", content: "x" }),
		`${PROOF_HEAD}\n- passed: "bash test.sh"\nDone. \`npm run lint\` passed.`,
	]);
	await say(session, "Go");
	const text = await reported("Quoted commands are data");
	const report = text.split("\n").find((line) => line.includes("Quoted commands are data"))!;
	const said = JSON.parse(report)
		.flatMap(({ content }: { content: unknown }) => JSON.stringify(content))
		.join("");
	assert.match(said, /- failed: \\+"bash test\.sh\\+"; files changed after it/);
	assert.match(said, /- passed: \\+"bash check\.sh\\+"; files changed after it/);
	assert.match(said, /no such command is in its transcript: \\+"npm run lint\\+"/);
	assert.doesNotMatch(said, /OUTPUT-WORDS|abc-secret/);
	assert.equal(said.split("[Checks, read by rule").length, 2, "its own copy of the head is none");
	const [line] = await linesFor(pi.owner);
	const { passed, failed, unknown, stale, claimed, changed } = line!;
	assert.deepEqual(
		{ passed, failed, unknown, stale, claimed, changed },
		{ passed: 1, failed: 1, unknown: 0, stale: 1, claimed: 1, changed: "yes" },
	);
	assert.equal(line!.session, session);
});

it("answers the captain at any time, for the sessions it may read alone, and tells no other session", async () => {
	const mine = await member("Mine", [make("check.sh", 0), bash("bash check.sh"), "Done."]);
	const other = await member("Other", [make("check.sh", 0), bash("bash check.sh"), "Theirs."], pi.root);
	await say(mine, "Go");
	await say(other, "Go");
	await reported("Done.");
	const now = await proofOf(mine);
	assert.deepEqual(
		now.proof?.checks.map(({ command, result, changed }) => [command, result, changed]),
		[["bash check.sh", "passed", "no"]],
	);
	assert.ok(now.proof!.whole && now.proof!.upTo > 0);
	await assert.rejects(proofOf(other), /you have no role there/);
	await assert.rejects(proofOf(mine, mine), /only the captain's own agent/);
	const link = await pi.server().client(agentOf(mine), context);
	await assert.rejects(
		link.root(async (ctx) => {
			const proof = await ctx.get(SessionProof, { session: other });
			return withTicks(proof, "read")!.look({}, ctx);
		}, context),
	);
	assert.deepEqual(
		(await linesFor(agentOf(mine), mine)).map(({ session }) => session),
		[mine],
	);
	const share = async (role: "viewer" | null) =>
		(await pi.server().client(pi.owner, context)).root(async (ctx) => {
			const place = withTicks(await ctx.get(Workspace, { workspace: other }), "share")!;
			const party = { kind: "agent", session: chat } as const;
			if (role === null) await place.unsetRole({ party }, ctx);
			else await place.setRole({ party, role }, ctx);
		}, context);
	await share("viewer");
	await eventually("its checks", async () => (await proofOf(other)).proof?.checks.length === 1);
	assert.ok(!(await linesFor(pi.owner)).some(({ session }) => session === other), "it is not in the crew");
	await share(null);
	await assert.rejects(proofOf(other), /no role there/);
});

it("starts no run and is no activity, after a restart too; archived it can't be known", async () => {
	const session = await member("Quiet", [make("check.sh", 0), bash("bash check.sh"), "Done.", "SECOND"]);
	await say(session, "Go");
	await reported("Done.");
	const before = await eventually("its rest", async () => {
		const facts = await factsOf(session);
		return (facts?.summary as { run?: string } | null)?.run === "idle" && facts;
	});
	const words = await pi.transcript(session);
	const first = await proofOf(session);
	await pi.restart();
	const again = await proofOf(session);
	assert.deepEqual(again, first, "read anew by a worker that has just started");
	assert.deepEqual(await factsOf(session), before);
	assert.equal(await pi.transcript(session), words);
	const archive = async (archived: boolean) =>
		(await pi.server().client(pi.owner, context)).root(async (ctx) => {
			const place = withTicks(await ctx.get(Workspace, { workspace: captain }), "move")!;
			await place.archiveWorkspace({ workspace: session, archived }, ctx);
		}, context);
	await archive(true);
	await assert.rejects(proofOf(session), /can't read session/);
	await archive(false);
	assert.deepEqual((await proofOf(session)).proof, first.proof);
});

it("reads a session whose run failed", async () => {
	const session = await member("Broken", [make("test.sh", 3), bash("bash test.sh"), "Halfway."]);
	await say(session, "Go");
	await reported("Halfway.");
	await pi.setModel(session, null);
	// Its worker takes up the change a moment later; a run before that still answers.
	const now = await eventually("a run that failed", async () => {
		await say(session, `Again ${Date.now()}`);
		await new Promise((done) => setTimeout(done, 1_000));
		const seen = await proofOf(session);
		return seen.state === "failed" && seen;
	});
	assert.match(await reported("run failed]"), /run failed\].*- failed: \\"bash test\.sh\\"/);
	assert.deepEqual(
		now.proof?.checks.map(({ result }) => result),
		["failed"],
	);
});

it("counts what a subagent ran and changed, by its name", async () => {
	const model = await pi.model("Helper", [
		callAnswer("write", { path: "a.ts", content: "x" }),
		bash("bash check.sh | tail -1"),
		"It is checked.",
	]);
	const asked = JSON.stringify({ name: "Helper", task: "Check it", wait: true, model });
	const session = await member("Boss", [
		make("check.sh", 0),
		bash("bash check.sh"),
		callAnswer("codemode", { code: `return await tools.pi__subagents__tools__spawn(${asked})` }),
		"Done.",
	]);
	await say(session, "Go");
	await reported("Done.");
	const { proof } = await proofOf(session);
	assert.deepEqual(
		proof?.checks.map(({ command, result, why, by }) => [command, result, why, by]),
		[["bash check.sh", "unknown", "pipe", "Helper"]],
		"the same check in the same folder: the last run counts",
	);
	assert.equal(proof?.changed, "yes");
});

it("goes on serving a session still on version 10", async () => {
	await onCrew(pi, agentOf(chat), chat, async (_crew, ctx, where) => {
		const old = withTicks(await ctx.get(CrewKindV10.contract, where), "work")!;
		assert.deepEqual((await old.list({}, ctx)).crew, []);
	});
});
