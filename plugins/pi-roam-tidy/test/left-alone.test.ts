// What is never archived by a rule, each by itself, on a real server with real session workers and a scripted model:
// every session here is long past its days, so only its own reason keeps it.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { type SessionId, sessionOf, until, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionPresence } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { Keep } from "../contract.ts";
import type { Reason } from "../reasons.ts";
import { PINNED } from "../selections.ts";
import { clock, DAY, eventually, script, type TestPi, testPi, timers } from "./pi.ts";

let pi: TestPi;
beforeEach(async () => {
	pi = await testPi();
});
afterEach(async () => {
	const errors = [...pi.server().errors].map((error) => String((error as { error?: unknown }).error ?? error));
	await pi.close();
	assert.deepEqual(errors, []);
});

/** Looks after the rule once `sessions` rested ten days: a plain one goes, these stay. */
async function staysUnder(sessions: readonly SessionId[]): Promise<void> {
	const plain = await pi.session("Plain");
	await pi.turnOn();
	clock.forward(10 * DAY);
	await pi.tick();
	assert.equal(await pi.archived(plain), true, "the rule is at work");
	for (const session of sessions) assert.equal(await pi.archived(session), false);
	assert.equal((await pi.rule()).trouble, "");
}
/** The list says `reason` of `session`, and a press that agreed to nothing leaves it, for that reason. */
async function says(session: SessionId, reason: Reason): Promise<void> {
	assert.ok((await pi.why(session))?.includes(reason), `${reason}: ${await pi.why(session)}`);
	const { archived, left } = await pi.archive([session]);
	assert.equal(archived, 0);
	assert.ok(left[0]?.why.includes(reason));
}

it("one that works, with a message queued behind it, also when a person ticked it", async () => {
	const slow = await pi.model("Slow", [callAnswer("bash", { command: "sleep 100" }), "Late."]);
	const session = await pi.session("Slow", pi.place, { model: slow });
	await pi.say(session, "Go");
	await eventually("work", async () => (await pi.factsOf(session))?.attention === "working");
	await pi.say(session, "And then this");
	await says(session, "working");
	assert.equal((await pi.archive([session], ["working"])).archived, 0);
	await staysUnder([session]);
});

it("one whose subagent still works", async () => {
	const model = await pi.model("Helper", [callAnswer("bash", { command: "sleep 100" }), "Found."]);
	const helper = JSON.stringify({ name: "Helper", task: "Look", model });
	const boss = await pi.model("Boss", [script(`return await tools.pi__subagents__tools__spawn(${helper})`), "Sent."]);
	const session = await pi.session("Boss", pi.place, { model: boss });
	await pi.say(session, "Go");
	await eventually("its answer", async () => {
		const summary = (await pi.factsOf(session))?.summary as { answeredAt: number; run: string; busy: number } | null;
		return (
			summary !== null &&
			summary !== undefined &&
			summary.answeredAt > 0 &&
			summary.run === "idle" &&
			summary.busy > 0
		);
	});
	await pi.read(session);
	await says(session, "working");
	await staysUnder([session]);
});

it("one that waits for an answer", async () => {
	const ask = `return await tools.pi__things__workspace__ask({ question: "Send it?" })`;
	const session = await pi.answered("Asks", [script(ask), "I asked."]);
	await says(session, "asks");
	await staysUnder([session]);
});

it("one that failed", async () => {
	const session = await pi.session("Broken");
	await pi.say(session, "Go");
	await pi.rested(session);
	await says(session, "failed");
	await staysUnder([session]);
});

it("one with an answer its person hasn't seen, which they may tick", async () => {
	const session = await pi.answered("Unseen", ["First.", "Second."]);
	assert.deepEqual(await pi.why(session), []);
	const before = (await pi.factsOf(session))!.touchedAt;
	await pi.say(session, "Again");
	await eventually(
		"the second",
		async () =>
			(await pi.factsOf(session))!.touchedAt > before &&
			(await pi.factsOf(session))!.attention === "none" &&
			(await pi.why(session))?.length !== 0,
	);
	await says(session, "unseen");
	await staysUnder([session]);
	assert.equal((await pi.archive([session], ["unseen"])).archived, 1);
});

it("one that is pinned, and one marked to be kept", async () => {
	const pinned = await pi.session("Pinned");
	const kept = await pi.session("Kept");
	await pi.mark(pinned, PINNED, true);
	await pi.mark(kept, Keep.name, true);
	await says(pinned, "pinned");
	await says(kept, "kept");
	assert.equal((await pi.archive([kept], ["kept"])).archived, 0);
	await staysUnder([pinned, kept]);
	await pi.mark(kept, Keep.name, false);
	assert.equal((await pi.archive([kept])).archived, 1);
});

it("one somebody has open", async () => {
	const session = await pi.session("Open");
	const reader = Promise.withResolvers<void>();
	const reading = pi.as(pi.owner, async (ctx) => {
		const here = await ctx.get(SessionPresence, { session });
		await until(here.count, (count) => count === 1, ctx);
		await reader.promise;
	});
	await eventually("the reader", async () => (await pi.why(session))?.includes("open"));
	await says(session, "open");
	await staysUnder([session]);
	reader.resolve();
	await reading;
});

it("one with a program running in a terminal, and one whose agent used one and closed it", async () => {
	const open = `await tools.pi__terminals__tools__open({ name: "work", command: "sleep 600" })`;
	const running = await pi.answered("Runs", [script(`return ${open}`), "It runs."]);
	await eventually("the terminal", async () => (await pi.why(running))?.includes("terminal"));
	const closed = await pi.answered("Closed", [
		script(`${open}; return await tools.pi__terminals__tools__close({ window: 1 })`),
		"All closed.",
	]);
	await says(running, "terminal");
	assert.deepEqual(await pi.why(closed), []);
	assert.deepEqual((await pi.archive([closed])).left[0]?.why, ["terminal"]);
	// Remembered: the list says it from now on.
	assert.deepEqual(await pi.why(closed), ["terminal"]);
	await staysUnder([running, closed]);
	// A kept terminal outlives its Pi: its session's archive ends it.
	await pi.setArchived(running, true);
	await new Promise((done) => setTimeout(done, 1_500));
});

it("one a stored sleep, an automation or a schedule of badlogic's Automation is to wake", async () => {
	const reminded = await pi.answered("Reminded", [callAnswer("remind_later", {}), "I come back to it."]);
	const woken = await pi.session("Woken");
	timers.sessions.add(woken);
	const scheduled = await pi.answered("Scheduled", [
		script(`return "tools.badlogic__automation__tools__schedule was called"`),
		"Every day at nine.",
	]);
	await says(woken, "wakes");
	for (const session of [reminded, scheduled]) assert.ok((await pi.archive([session])).left[0]?.why.includes("wakes"));
	await staysUnder([reminded, woken, scheduled]);
});

it("one whose last answer asks something", async () => {
	const session = await pi.answered("Question", ["The draft is ready. Shall I send it?"]);
	assert.deepEqual((await pi.archive([session])).left[0]?.why, ["question"]);
	await staysUnder([session]);
});

it("a captain's chat and crew, also when a person ticked them", async () => {
	const captain = await pi.captain("Captain");
	const crew = await pi.session("Crew", captain);
	await says(crew, "crew");
	assert.equal((await pi.archive([crew], ["crew"])).archived, 0);
	await staysUnder([crew]);
});

it("one where its person may not archive, also when that ended only just before", async () => {
	const ben = await pi.person("Ben", pi.place, "participant");
	const session = await pi.session("Theirs");
	assert.deepEqual(await pi.why(session, ben), ["denied"]);
	assert.deepEqual((await pi.archive([session], ["denied"], ben)).left[0]?.why, ["denied"]);
	await pi.setRole(ben, pi.place, "editor");
	await pi.turnOn({ days: 7, places: null }, ben);
	clock.forward(10 * DAY);
	await pi.setRole(ben, pi.place, "participant");
	await pi.tick();
	assert.equal(await pi.archived(session), false);
	await pi.setRole(ben, pi.place, "none");
	assert.deepEqual(await pi.look({ kind: "all" }, ben), []);
	await pi.tick();
	assert.equal(await pi.archived(session), false);
});

it("one in which somebody wrote between the list and the archive", async () => {
	const session = await pi.answered("Late", ["Done.", "Shall I go on?"]);
	const [row] = await pi.look({ kind: "sessions", sessions: [session] });
	assert.deepEqual(row?.why, []);
	await pi.say(session, "One more thing");
	await eventually("its answer", async () => ((await pi.why(session)) ?? []).includes("unseen"));
	assert.equal((await pi.archive([session], row!.why)).archived, 0);
	assert.equal(await pi.archived(session), false);
});

it("nothing deletes: what was archived is all there once restored", async () => {
	const session = await pi.answered("Whole", ["All sent."]);
	assert.equal((await pi.archive([session])).archived, 1);
	await pi.setArchived(session, false);
	const name = await pi.asServer(async (ctx) => {
		const { info } = await ctx.get(Workspace, { workspace: session as unknown as WorkspaceId });
		return (await until(info, () => true, ctx)).name;
	});
	assert.equal(name, "Whole");
	assert.equal(sessionOf(session as unknown as WorkspaceId), session);
});
