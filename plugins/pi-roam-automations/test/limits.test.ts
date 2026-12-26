// What bounds automations: how many new sessions a person's start in a day, how close together an agent's own runs come,
// where an agent may set one, and that a run under way is found whatever the clock did. Each on a real server.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { AgentAutomations, type AutomationId, NEW_SESSIONS_MAX, PERSON_MAX, RUNS_KEPT } from "../own.ts";
import { DAYS, type When } from "../when.ts";
import { clock, DRAFT, eventually, fresh, HOUR, MINUTE, script, type TestPi, testPi, wake } from "./pi.ts";

let pi: TestPi;
beforeEach(async () => {
	pi = await testPi();
});
afterEach(() => pi.close());

const { archive: _archive, ...OWN } = DRAFT;
type Agent = Parameters<Parameters<typeof asAgent>[1]>[0];
const asAgent = <T>(
	session: SessionId,
	act: (own: Awaited<ReturnType<typeof ownOf>>, ctx: Parameters<Parameters<TestPi["as"]>[1]>[0]) => Promise<T>,
) => pi.as({ kind: "worker", session }, async (ctx) => act(await ownOf(ctx), ctx));
const ownOf = (ctx: Parameters<Parameters<TestPi["as"]>[1]>[0]) => ctx.get(AgentAutomations, {});
const now = () => Date.now() as never;
const END = { why: "", detail: "", answer: "", model: "", pause: "" } as const;
/** A clock time `minutes` from now, every day. */
const daily = (minutes: number) =>
	({
		kind: "clock" as const,
		time: new Date(Date.now() + minutes * MINUTE).toISOString().slice(11, 16),
		days: [...DAYS],
		zone: "UTC",
	}) satisfies When;

/** Makes `count` new sessions for `automation`, as far as the limit counts them. */
const makes = (automation: AutomationId, count: number) =>
	pi.store(async (store, ctx) => {
		for (let made = 0; made < count; made++) {
			const run = await store.claimNow({ automation, now: now() }, ctx);
			assert.equal(await store.making({ run, now: now(), max: NEW_SESSIONS_MAX }, ctx), true);
			await store.end({ run, state: "done", ...END, now: now() }, ctx);
		}
	});

it("counts a day's new sessions over removing, editing and the runs no longer kept", async () => {
	assert.equal(NEW_SESSIONS_MAX, 20);
	await pi.defaults(["All quiet."]);
	const first = await pi.make({ target: fresh(pi.place) });
	await makes(first, NEW_SESSIONS_MAX);
	await pi.onMine(pi.owner, async (mine, ctx) => mine.remove({ automation: first }, ctx));
	const again = await pi.make({ target: fresh(pi.place) });
	await pi.onMine(pi.owner, async (mine, ctx) => mine.change({ automation: again, task: "Other" }, ctx));
	// Runs that make no session push the counted ones out of the history.
	await pi.store(async (store, ctx) => {
		for (let made = 0; made <= RUNS_KEPT; made++) {
			const run = await store.claimNow({ automation: again, now: now() }, ctx);
			await store.end({ run, state: "done", ...END, now: now() }, ctx);
		}
	});
	await pi.runNow(again);
	const run = await pi.ended(again);
	assert.deepEqual([run.state, run.why, (await pi.row(again)).paused], ["failed", "limit", "limit"]);
	assert.deepEqual(await pi.sessionsIn(), []);
	// Another person has a day of their own.
	const ben = await pi.person("Ben", pi.place);
	const his = await pi.make({ target: fresh(pi.place) }, ben);
	await makes(his, 1);
});

it("keeps an agent's own runs 15 minutes apart, over change, remove and make", async () => {
	const session = await pi.makeSession(
		"Own",
		{ model: await pi.model("Own", ["Ran."]) },
		pi.place,
		await pi.person("Ben", pi.place),
	);
	const ran = async (automation: AutomationId) => (await pi.runs(automation)).length;
	const first = (await asAgent(session, (own, ctx) => own.schedule({ ...OWN, when: daily(1) }, ctx))).automation;
	clock.forward(2 * MINUTE);
	await pi.look();
	await pi.ended(first);
	assert.equal(await ran(first), 1);
	// Moved to the next minute.
	await asAgent(session, (own, ctx) => own.change({ automation: first, when: daily(1) }, ctx));
	clock.forward(2 * MINUTE);
	await pi.look();
	assert.equal(await ran(first), 1);
	// Removed and made anew, twice.
	await asAgent(session, (own, ctx) => own.remove({ automation: first }, ctx));
	const more: AutomationId[] = [];
	for (const name of ["A", "B"])
		more.push((await asAgent(session, (own, ctx) => own.schedule({ ...OWN, name, when: daily(1) }, ctx))).automation);
	clock.forward(2 * MINUTE);
	await pi.look();
	const both = async () => (await ran(more[0]!)) + (await ran(more[1]!));
	assert.equal(await both(), 0);
	clock.forward(12 * MINUTE);
	await pi.look();
	assert.equal(await both(), 1);
	clock.forward(10 * MINUTE);
	await pi.look();
	assert.equal(await both(), 1);
	clock.forward(6 * MINUTE);
	await pi.look();
	assert.equal(await both(), 2, "put off, not dropped");
});

it("lets no agent undo what a person paused, or go around it", async () => {
	const session = await pi.makeSession("Own", {}, pi.place, await pi.person("Ben", pi.place));
	const schedule = (name: string) => asAgent(session, (own, ctx) => own.schedule({ ...OWN, name }, ctx));
	const { automation } = await schedule("Paused");
	const other = (await schedule("Other")).automation;
	await pi.onMine(pi.owner, async (mine, ctx) => mine.pause({ automation }, ctx));
	const refused = (act: (own: Agent, ctx: never) => Promise<unknown>) =>
		assert.rejects(asAgent(session, act as never), /a person paused it/);
	await asAgent(session, (own, ctx) => own.pause({ automation }, ctx));
	assert.equal((await pi.row(automation)).paused, "person", "an agent's pause takes nothing over");
	await refused((own, ctx) => own.resume({ automation }, ctx));
	await refused((own, ctx) => own.remove({ automation }, ctx));
	await refused((own, ctx) => own.change({ automation, task: "The same" }, ctx));
	await refused((own, ctx) => own.schedule({ ...OWN, name: "Again" }, ctx));
	await refused((own, ctx) => own.change({ automation: other, task: OWN.task }, ctx));
	assert.deepEqual((await pi.list()).map(({ name }) => name).sort(), ["Other", "Paused"]);
	await pi.onMine(pi.owner, async (mine, ctx) => mine.resume({ automation }, ctx));
	await schedule("Again");
});

it("has an agent set automations by itself only in a session a person made", async () => {
	const code = `try { return "SET " + (await tools.edgardo__automations__tools__schedule({ name: "More", task: "More", when: { kind: "every", minutes: 15 } })).automation } catch (error) { return "REFUSED " + error.message }`;
	await pi.defaults([script(code), "Tried."]);
	const id = await pi.make({ target: fresh(pi.place) });
	await pi.runNow(id);
	const run = await pi.ended(id);
	assert.match(await pi.transcript(run.session!), /REFUSED .*propose/);
	// Nor one made from there, by its agent.
	const child = await pi.asServer(async (ctx) => {
		const by = { kind: "agent", session: run.session! } as const;
		const made = { workspace: pi.place, name: "Child", input: {}, by };
		return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace);
	});
	await assert.rejects(
		asAgent(child, (own, ctx) => own.schedule(OWN, ctx)),
		/propose/,
	);
	assert.equal((await pi.list()).length, 1);
});

it("knows who made a session by what no role given later changes", async () => {
	const ben = await pi.person("Ben", pi.root);
	const schedule = (session: SessionId) => asAgent(session, (own, ctx) => own.schedule(OWN, ctx));
	const seed = await pi.makeSession("Seed", {});
	const inPlace = (where: typeof pi.place, by: object) =>
		pi.asServer(async (ctx) => {
			const made = { workspace: where, name: "Made", input: {}, by } as never;
			return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace);
		});
	const byAgent = await inPlace(pi.place, { kind: "agent", session: seed });
	await assert.rejects(schedule(byAgent), /propose/);
	for (const role of ["viewer", "admin"] as const) {
		await pi.setRole(pi.owner, byAgent as never, role);
		await assert.rejects(schedule(byAgent), /propose/, `the owner made ${role}`);
		await pi.setRole(ben, byAgent as never, role);
		await assert.rejects(schedule(byAgent), /propose/, `Ben made ${role}`);
	}
	// Ben made the project: that says nothing of the sessions in it.
	const his = await pi.asServer(async (ctx) => {
		const by = { kind: "person", person: ben.person } as const;
		const made = { workspace: pi.root, name: "His", input: { folder: pi.folder }, by } as never;
		return (await makeWorkspace(await ctx.get(Things, {}), Project, made, ctx)).workspace;
	});
	const inHis = await inPlace(his, { kind: "agent", session: seed });
	await assert.rejects(schedule(inHis), /propose/);
	await pi.setRole(ben, inHis as never, "viewer");
	await assert.rejects(schedule(inHis), /propose/);
	// The Pi's owner is an Admin everywhere: whether they made one can't be told, so it is asked.
	await assert.rejects(schedule(seed), /propose/);
	await schedule(await pi.makeSession("Ben's", {}, pi.place, ben));
	assert.equal((await pi.list()).length, 1);
});

it("has an agent set an automation only when a person asked it last", async () => {
	const ben = await pi.person("Ben", pi.place);
	const set = (name: string) =>
		script(
			`try { return "SET " + (await tools.edgardo__automations__tools__schedule({ name: "${name}", task: "Look", when: { kind: "every", minutes: 60 } })).name } catch (error) { return "REFUSED " + error.message }`,
		);
	const model = await pi.model("Own", [set("One"), "Tried.", set("Two"), "Tried again."]);
	const session = await pi.makeSession("Own", { model }, pi.place, ben);
	const send = (author: object, text: string) =>
		pi.asServer(async (ctx) =>
			(await ctx.get(SessionControl, { session })).send({ text, author, requestId: text } as never, ctx),
		);
	await send({ kind: "agent", session: await pi.makeSession("Other", {}), name: "Other" }, "Set one");
	await eventually("the first answer", async () => (await pi.transcript(session)).includes("Tried."));
	assert.match(await pi.transcript(session), /REFUSED [^"]*propose/);
	assert.deepEqual(await pi.list(), []);
	await pi.say(session, "Yes, set it");
	await eventually("the second answer", async () => (await pi.transcript(session)).includes("Tried again."));
	assert.deepEqual(
		(await pi.list()).map(({ name }) => name),
		["Two"],
	);
});

it("refuses one automation too many of a person's, those their sessions' agents set among them", async () => {
	const ben = await pi.person("Ben", pi.place);
	const session = await pi.makeSession("Own", {}, pi.place, ben);
	await asAgent(session, (own, ctx) => own.schedule(OWN, ctx));
	for (let made = 1; made < PERSON_MAX; made++) await pi.make({ name: `N${made}`, target: fresh(pi.place) }, ben);
	assert.equal((await pi.list(ben)).length, PERSON_MAX);
	await assert.rejects(pi.make({ target: fresh(pi.place) }, ben), /100 automations/);
	await assert.rejects(
		asAgent(session, (own, ctx) => own.schedule({ ...OWN, name: "Two" }, ctx)),
		/100 automations/,
	);
});

it("finds the run under way when the clock went back, and stops it", async () => {
	await pi.defaults([callAnswer("bash", { command: "sleep 60" }), "Late."]);
	clock.forward(5 * HOUR);
	const id = await pi.make({ target: fresh(pi.place) });
	// One that is over, started before the clock was wrong, would be the newest again.
	await pi.runNow(id);
	await eventually("it at work", async () => (await pi.runs(id))[0]!.model !== "");
	clock.reset();
	await assert.rejects(pi.runNow(id), /still under way/);
	await pi.store(async (store, ctx) => {
		// As an older version left it: a run that ended, newer by the clock.
		await assert.rejects(store.claimNow({ automation: id, now: (Date.now() + 9 * HOUR) as never }, ctx), /under way/);
	});
	const session = (await pi.row(id)).last!.session!;
	await pi.onMine(pi.owner, async (mine, ctx) => mine.stop({ automation: id }, ctx));
	assert.deepEqual(
		(await pi.runs(id)).map(({ state }) => state),
		["stopped"],
	);
	await eventually("its session at rest", async () =>
		pi.asServer(async (ctx) => (await (await ctx.get(SessionControl, { session })).answer({}, ctx)).state === "idle"),
	);
});

it("finds an open run behind one that is newer by the clock", async () => {
	const id = await pi.make({ target: wake(await pi.makeSession("Desk", {})) });
	await pi.store(async (store, ctx) => {
		const later = (Date.now() + HOUR) as never;
		const over = await store.claimNow({ automation: id, now: later }, ctx);
		await store.end({ run: over, state: "done", ...END, now: later }, ctx);
		// The clock is right again.
		const open = await store.claimNow({ automation: id, now: now() }, ctx);
		await assert.rejects(store.claimNow({ automation: id, now: now() }, ctx), /still under way/);
		await pi.onMine(pi.owner, async (mine, own) => mine.stop({ automation: id }, own));
		assert.equal((await store.run({ run: open }, ctx))!.state, "stopped");
	});
});

it("sends nothing for an automation removed while it was being sent", async () => {
	const session = await pi.makeSession("Desk", { model: await pi.model("Desk", ["Ran."]) });
	const id = await pi.make({ target: wake(session) });
	// Its worker starts first, which takes a while.
	const running = pi.runNow(id);
	await running;
	await eventually("it on its way", async () => {
		const runs = await pi.runs(id);
		return runs[0]!.state === "sending" || runs[0]!.state === "working";
	});
	const [run] = await pi.runs(id);
	await pi.onMine(pi.owner, async (mine, ctx) => mine.remove({ automation: id }, ctx));
	await new Promise((done) => setTimeout(done, 4_000));
	assert.equal(run!.state, "sending", "removed before it was sent");
	assert.doesNotMatch(await pi.transcript(session), /Look at the news/);
});

it("pauses at once, and says why, when its model or the place's machine is not to be had", async () => {
	const model = await pi.model("Gone", ["Ran."]);
	const id = await pi.make({ target: { ...fresh(pi.place), model } as ReturnType<typeof fresh> });
	await pi.removeThing(model.provider as never);
	await pi.runNow(id);
	const run = await pi.ended(id);
	assert.deepEqual([run.state, run.why, (await pi.row(id)).paused], ["failed", "modelGone", "modelGone"]);
	assert.deepEqual(await pi.sessionsIn(), []);
	// The place's own machine, which is none a person may use.
	await pi.defaultMachine("no-machine");
	await assert.rejects(pi.make({ target: fresh(pi.place) }), /machineAccess/);
});

it("makes one automation of one proposal, whoever approves it second", async () => {
	const ben = await pi.person("Ben", pi.place);
	const draft = { ...DRAFT, target: fresh(pi.place) };
	const approve = (who: typeof ben) =>
		pi.onMine(who, async (mine, ctx) => mine.make({ draft, request: "one-request" as never }, ctx));
	await approve(pi.owner);
	await assert.rejects(approve(ben), /already approved/);
	assert.deepEqual(await pi.list(ben), []);
});
