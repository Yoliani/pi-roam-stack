// Goals on a real server: who may decide about one, what approving does, its history, its budget, and what the crew
// spent.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	type Ctx,
	type PiRoamPrincipal,
	type SessionId,
	until,
	type WithTicks,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { callAnswer, within } from "@earendil-works/pi-roam/v1/testing";
import { CrewKind, CrewKindV4, CrewKindV5, type GoalTerms } from "../contract.ts";
import { eventually, onCrew, type TestPi, testPi } from "./pi.ts";

let pi: TestPi;
let captain: WorkspaceId;
let chat: SessionId;
beforeEach(async () => {
	pi = await testPi();
	captain = await pi.makeCaptain("Web", { location: pi.at(), model: await pi.model("Captain", ["Noted."]) });
	chat = await eventually("the captain's chat", async () => (await pi.summaryOf(captain))?.session);
});
afterEach(() => pi.close());

const agentOf = (session: SessionId) => ({ kind: "worker", session }) as const;

const TERMS: GoalTerms = {
	title: "Make the sign-up page fast",
	metric: { unit: "ms", baseline: 900, target: 300, direction: "down" },
	parts: 10,
	proof: "npm run bench, three runs",
	crew: 9,
	budget: 5,
};

/** Calls as the captain's own agent, or as another session's. */
const work = <T>(
	act: (crew: WithTicks<typeof CrewKind.contract, ["work"]>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	session: SessionId = chat,
): Promise<T> => onCrew(pi, agentOf(session), session, (crew, ctx) => act(withTicks(crew, "work")!, ctx));

let calls = 0;
const propose = (terms: Partial<GoalTerms> = {}, call = `p${calls++}`) =>
	work((crew, ctx) => crew.propose({ terms: { ...TERMS, ...terms }, call }, ctx));

type Said = { goal: number; value?: number; done?: number; note: string; evidence?: string; met?: boolean };
const progress = (said: Said, call = `r${calls++}`) => work((crew, ctx) => crew.progress({ ...said, call }, ctx));

/** The captain's goals, history, limit and spend as the page reads them. */
const shown = () =>
	onCrew(pi, pi.owner, captain, async (crew, ctx) => {
		const read = withTicks(crew, "read")!;
		const settled = within("the captain's state", ctx);

		return {
			goals: await until(read.goals, () => true, settled),
			steps: await until(read.steps, () => true, settled),
			limit: await until(read.limit, () => true, settled),
			spent: await until(read.spent, () => true, settled),
		};
	});

const agree = (goal: number, revision: number, terms: GoalTerms = TERMS, note = "") =>
	onCrew(pi, pi.owner, captain, (crew, ctx) => withTicks(crew, "edit")!.agree({ goal, revision, terms, note }, ctx));

const settle = (goal: number, revision: number, to: "active" | "paused" | "ended" | "declined", note = "") =>
	onCrew(pi, pi.owner, captain, (crew, ctx) => withTicks(crew, "edit")!.settle({ goal, revision, to, note }, ctx));

const said = (text: string) =>
	eventually(text, async () => {
		const all = await pi.transcript(chat);
		return all.includes(text) && all;
	});

it("goes from a proposal to work on the terms a person set, which may raise the crew limit", async () => {
	const { goal } = await propose();
	assert.equal(goal, 1);
	assert.equal((await pi.summaryOf(captain))?.proposal, TERMS.title);
	assert.equal((await shown()).limit, 4, "a proposal alone raises nothing");
	await assert.rejects(progress({ goal, value: 800, note: "x" }), /not at work/);
	await agree(goal, 1, { ...TERMS, crew: 7, budget: 2.5 }, "Not the images.");
	const { goals, limit, steps } = await shown();
	assert.equal(limit, 7, "to the size the person approved, not the one proposed");
	assert.deepEqual(
		[goals[0]!.status, goals[0]!.terms.crew, goals[0]!.terms.budget, goals[0]!.revision],
		["active", 7, 2.5, 2],
	);
	assert.deepEqual([steps[0]!.kind, steps[0]!.note], ["approved", "Not the images."]);
	assert.equal((await pi.summaryOf(captain))?.proposal, "");
	// Its prompt is stored after the message: the later of the two is what to wait for.
	const told = await said("Goal 1, at work: Make the sign-up page fast");
	assert.match(told, /Not the images\./);
	assert.match(told, /A person approved goal 1/);
	assert.match(told, /Crew at work at once, at most: 7/);
	assert.match(told, /- Number: from 900 down to 300 ms/);
});

it("lets no agent decide about a goal or raise a limit, whatever role it was given", async () => {
	const { goal } = await propose({ crew: 20 });
	const member = await pi.makeSession(captain, "One", { model: await pi.model("One", ["ok"]) });
	for (const agent of [chat, member]) {
		await onCrew(pi, pi.owner, captain, async (_crew, ctx) => {
			const share = withTicks(await ctx.get(Workspace, { workspace: captain }), "share")!;
			await share.setRole({ party: { kind: "agent", session: agent }, role: "admin" }, ctx);
		});
		await onCrew(pi, agentOf(agent), agent, async (crew) => {
			assert.equal(withTicks(crew, "edit"), undefined);
			// The server hands an agent no reference to them: there is nothing to call, whatever its code tries.
			const all = crew as unknown as Record<string, unknown>;
			for (const method of ["agree", "settle", "setLimit"]) assert.equal(all[method], undefined, method);
			assert.equal(typeof all.propose, "function");
		});
	}
	await assert.rejects(
		work((crew, ctx) => crew.propose({ terms: TERMS, call: "m" }, ctx), member),
		/only the captain/,
	);
	// And behind that, the methods themselves take a person only: not even the server's own code.
	const { thing } = await onCrew(pi, pi.owner, captain, async (_crew, _ctx, at) => at);
	await pi.asServer(async (ctx) => {
		const crew = withTicks(await ctx.get(CrewKind.contract, { workspace: captain, thing }), "edit")!;
		await assert.rejects(crew.agree({ goal, revision: 1, terms: TERMS, note: "" }, ctx), /only a person decides/);
		await assert.rejects(crew.settle({ goal, revision: 1, to: "declined", note: "" }, ctx), /only a person decides/);
	});
	const { goals, limit } = await shown();
	assert.deepEqual([goals[0]!.status, limit], ["proposed", 4]);
	await assert.rejects(propose({ crew: 21 }), "past the highest limit there is");
	await assert.rejects(agree(goal, 1, { ...TERMS, crew: 21 }));
	assert.equal((await shown()).limit, 4);
});

it("refuses a person's word on a proposal the captain changed meanwhile", async () => {
	const { goal } = await propose({}, "same");
	assert.equal((await propose({ crew: 20 }, "same")).goal, goal, "a call tried again proposes nothing more");
	assert.equal((await shown()).goals[0]!.revision, 1);
	assert.equal((await propose({ crew: 20 })).goal, goal, "a new one takes the open one's place");
	await assert.rejects(agree(goal, 1), /changed meanwhile/);
	await assert.rejects(settle(goal, 1, "declined"), /changed meanwhile/);
	await assert.rejects(settle(goal, 2, "active"), /can't become/, "approving is its own act");
	await settle(goal, 2, "declined", "Too early.");
	assert.match(await said("Too early."), /A person declined goal 1/);
	assert.equal((await shown()).goals[0]!.status, "declined");
	assert.equal((await propose()).goal, 2);
	await assert.rejects(propose({ metric: { unit: "ms", baseline: 1, target: 2, direction: "down" } }), /below/);
});

it("keeps the progress with its evidence, once per call, and across a restart", async () => {
	const { goal } = await propose();
	await agree(goal, 1);
	await progress({ goal, value: 700, done: 2, note: "Smaller pictures", evidence: "commit abc, bench 700" }, "one");
	await progress({ goal, value: 700, done: 2, note: "Smaller pictures" }, "one");
	await progress({ goal, value: 0, note: "Below zero is no gap" });
	await assert.rejects(progress({ goal, done: 11, note: "x" }), /only 10 parts/);
	await assert.rejects(progress({ goal: 9, note: "x" }), /not at work/);
	await pi.restart();
	const { goals, steps } = await shown();
	assert.deepEqual([goals[0]!.value, goals[0]!.done], [0, 2], "what is left out stays, and 0 is a value");
	assert.deepEqual(
		steps.map(({ kind, value, done, note, evidence }) => [kind, value, done, note, evidence]),
		[
			["progress", 0, null, "Below zero is no gap", ""],
			["progress", 700, 2, "Smaller pictures", "commit abc, bench 700"],
			["approved", null, null, "", ""],
		],
	);
});

it("pauses, resumes, changes and ends a goal, and tells the captain", async () => {
	const { goal } = await propose({ metric: null, parts: null, budget: null });
	const terms = (await shown()).goals[0]!.terms;
	await agree(goal, 1, terms);
	await said("A person approved goal 1");
	await settle(goal, 2, "paused", "Wait for the release.");
	await onCrew(pi, pi.owner, captain, (crew, ctx) => withTicks(crew, "edit")!.setLimit({ limit: 3 }, ctx));
	await agree(goal, 3, { ...terms, title: "Make sign-up fast on phones" }, "");
	const paused = await said("PAUSED by a person");
	assert.match(paused, /A person changed your goal/);
	assert.doesNotMatch(paused, /Wait for the release/, "a pause wakes nobody");
	assert.equal((await shown()).limit, 3, "a change of the words leaves the limit a person lowered");
	await settle(goal, 4, "active");
	await said("A person resumed goal 1");
	await progress({ goal, note: "It loads at once", met: true });
	const next = await propose({ title: "Another" });
	await agree(next.goal, 1);
	const { goals, steps } = await shown();
	assert.deepEqual(
		goals.map(({ status }) => status),
		["active", "ended"],
		"a goal approved ends the one at work",
	);
	assert.deepEqual(
		steps.filter((step) => step.goal === goal).map(({ kind }) => kind),
		["ended", "progress", "resumed", "changed", "paused", "approved"],
	);
	await assert.rejects(progress({ goal, note: "late" }), /not at work/);
	await settle(next.goal, 2, "ended", "Enough.");
	await said("Enough.");
	assert.match(await said("A person ended goal 2"), /Start nothing more for it/);
});

it("starts nothing while the goal is paused, and goes on once a person resumes or ends it", async () => {
	const quick = await pi.model("Quick", ["Done.", "Done again."]);
	const start = (name: string) => work((crew, ctx) => crew.start({ name, brief: "Go", model: quick }, ctx));
	const { goal } = await propose({ budget: 1 });
	// A proposal alone holds nothing back.
	const { session } = await start("Before");
	await agree(goal, 1, { ...TERMS, budget: 1 });
	await tellSpent(session, 1);
	await settle(goal, 2, "paused");
	const refused = (error: Error) => {
		assert.match(error.message, /goal 1 is paused, so nothing was started/);
		assert.match(error.message, /until they resume or end the goal/);
		assert.doesNotMatch(error.message, /raise the budget/, "the pause is what holds it back now");
		return true;
	};
	await assert.rejects(start("Paused"), refused);
	await pi.restart();
	await assert.rejects(start("Paused"), refused, "also after a restart");
	assert.deepEqual((await pi.sessionsIn(captain)).map(({ name }) => name).sort(), ["Before", "Web"]);
	await work((crew, ctx) => crew.send({ session, message: "One more", steer: false, call: "more" }, ctx));
	await eventually("a session there goes on", async () => (await pi.transcript(session)).includes("Done again."));
	await settle(goal, 3, "active");
	await assert.rejects(start("Resumed"), /spent the budget/);
	await settle(goal, 4, "paused");
	await settle(goal, 5, "ended");
	await start("Ended");
});

const tellSpent = (session: SessionId, dollars: number, unpriced = false) =>
	work((crew, ctx) => crew.tellSpent({ dollars, unpriced }, ctx), session);

it("counts what the crew spent, once, and refuses starts past the goal's budget until a person raises it", async () => {
	const busy = await pi.model("Busy", [callAnswer("bash", { command: "sleep 100" })]);
	const start = (name: string) =>
		work((crew, ctx) => crew.start({ name, brief: "Go", model: busy }, ctx)).then(({ session }) => session);
	const early = await start("Early");
	await tellSpent(early, 2);
	const { goal } = await propose({ budget: 1 });
	await agree(goal, 1, { ...TERMS, budget: 1 });
	assert.deepEqual((await shown()).goals[0]!.spent, 0, "not what was spent before it");
	await tellSpent(early, 2.4);
	await tellSpent(early, 2.4);
	await tellSpent(early, 1);
	const late = await start("Late");
	await tellSpent(late, 0.5);
	// One a person moved in spent before it was in the crew.
	const joined = await pi.makeSession(captain, "Joined", { model: busy });
	await tellSpent(joined, 30);
	const before = await shown();
	assert.deepEqual([before.goals[0]!.spent, before.spent.dollars], [0.9, 2.9]);
	await start("Fits");
	await tellSpent(late, 0.6);
	await assert.rejects(start("Too much"), (error: Error) => {
		assert.match(error.message, /spent the budget of goal 1 \(\$1\)/);
		assert.match(error.message, /raise the budget/);
		return true;
	});
	const { crew } = await work((each, ctx) => each.list({}, ctx));
	assert.equal(crew.find(({ name }) => name === "Late")!.state, "working", "what works goes on");
	await pi.restart();
	await assert.rejects(start("Too much"), /spent the budget/, "also after a restart");
	const now = (await shown()).goals[0]!;
	await agree(goal, now.revision, { ...now.terms, budget: 3 });
	await start("Goes on");
	await assert.rejects(tellSpent(chat, 5), /only a crew session/);
});

it("reads what a session's own ledger holds, and says when a model has no price", async () => {
	const { goal } = await propose();
	await agree(goal, 1);
	assert.equal((await shown()).spent.unpriced, false);
	await work(async (crew, ctx) =>
		crew.start({ name: "One", brief: "Go", model: await pi.model("One", ["Done."]) }, ctx),
	);
	// The test's model costs nothing, so its tokens come without a price.
	const now = await eventually("its word", async () => {
		const all = await shown();
		return all.spent.unpriced && all;
	});
	assert.equal(now.spent.dollars, 0);
	assert.equal(now.goals[0]!.unpriced, true);
	await eventually("it in the captain's prompt", async () =>
		(await pi.transcript(chat)).includes("has no price in Pi, so this budget neither counts nor stops it"),
	);
});

it("notices an answer without a price whose provider counted no tokens either", async () => {
	await pi.close();
	pi = await testPi({}, "uncounted");
	captain = await pi.makeCaptain("Web", { location: pi.at(), model: await pi.model("Captain", ["Noted."]) });
	chat = await eventually("the captain's chat", async () => (await pi.summaryOf(captain))?.session);
	await work(async (crew, ctx) =>
		crew.start({ name: "One", brief: "Go", model: await pi.model("One", ["Done."]) }, ctx),
	);
	await eventually("its word", async () => (await shown()).spent.unpriced);
});

it("adds up what the crew's own models cost, over their runs and a restart, and holds the budget to it", async () => {
	await pi.close();
	pi = await testPi({}, "priced");
	captain = await pi.makeCaptain("Web", { location: pi.at(), model: await pi.model("Captain", ["Noted."]) });
	chat = await eventually("the captain's chat", async () => (await pi.summaryOf(captain))?.session);
	const { goal } = await propose();
	await agree(goal, 1, { ...TERMS, budget: 0.03 });
	const model = await pi.model("One", [callAnswer("bash", { command: "true" }), "Done.", "Again."]);
	const { session } = await work((crew, ctx) => crew.start({ name: "One", brief: "Go", model }, ctx));
	const spent = (dollars: number) =>
		eventually(`$${dollars}`, async () => (await shown()).spent.dollars === dollars && (await shown()));
	const first = await spent(0.02);
	assert.deepEqual([first.goals[0]!.spent, first.spent.unpriced], [0.02, false], "two answers, the captain's own not");
	await pi.restart();
	await work((crew, ctx) => crew.send({ session, message: "Again", steer: false, call: "again" }, ctx));
	await spent(0.03);
	await assert.rejects(
		work((crew, ctx) => crew.start({ name: "Two", brief: "Go", model }, ctx)),
		/spent the budget of goal 1/,
	);
});

it("takes a goal, and its progress, from the captain's own tools", async () => {
	const tool = "tools.edgardo__captains__crew__";
	const asked = { title: "Tidy all routes", parts: 3, proof: "npm test", crew: 6 };
	const model = await pi.model("Lead", [
		callAnswer("codemode", { code: `return await ${tool}propose(${JSON.stringify(asked)})` }),
		"Proposed.",
		callAnswer("codemode", {
			code: `return await ${tool}progress({ goal: 1, done: 3, note: "All tidy", evidence: "npm test passes" })`,
		}),
		"All done.",
	]);
	captain = await pi.makeCaptain("Lead", { purpose: "Tidy the routes.", location: pi.at(), model });
	const seen = await eventually("the proposal", async () => {
		const [goal] = (await shown().catch(() => undefined))?.goals ?? [];
		return goal;
	});
	assert.deepEqual(seen.terms, { ...asked, metric: null, budget: null });
	chat = (await pi.summaryOf(captain))!.session!;
	await said("Proposed.");
	await agree(1, 1, seen.terms);
	await said("All done.");
	assert.equal((await shown()).goals[0]!.done, 3);
});

it("goes on serving a session still on version 4", async () => {
	await onCrew(pi, agentOf(chat), chat, async (_crew, ctx, at) => {
		const old = withTicks(await ctx.get(CrewKindV4.contract, at), "work")!;
		assert.equal((await old.list({}, ctx)).limit, 4);
	});
});

it("goes on serving a page still on version 5, with the faces it knows", async () => {
	await onCrew(pi, pi.owner, captain, async (_crew, ctx, at) => {
		const old = withTicks(await ctx.get(CrewKindV5.contract, at), "edit")!;
		await old.setFace({ face: "drawn:7" }, ctx);
		await old.setLimit({ limit: 6 }, ctx);
	});
	assert.equal((await pi.summaryOf(captain))?.face, "drawn:7");
});
