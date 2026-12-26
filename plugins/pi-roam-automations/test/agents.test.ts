// What agents may set, and what of it people see: on a real server, called as a session's own agent and as people.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import type { RequestId, SessionId } from "@earendil-works/pi-roam/v1";
import { RequestInbox } from "@earendil-works/pi-roam/v1";
import { AgentAutomations, type AutomationId, Mine } from "../own.ts";
import { DRAFT, eventually, fresh, HOUR, script, type TestPi, testPi, wake } from "./pi.ts";

// One server for all: each case has sessions and people of its own.
let pi: TestPi;
/** Whose sessions' agents set automations by themselves: whether the Pi's owner made one can't be told. */
let ana: Awaited<ReturnType<TestPi["person"]>>;
before(async () => {
	pi = await testPi();
	ana = await pi.person("Ana", pi.place);
});
after(() => pi.close());

const { archive: _archive, ...OWN } = DRAFT;
const agentOf = (session: SessionId) => ({ kind: "worker", session }) as const;
const asAgent = <T>(session: SessionId, act: (own: Awaited<ReturnType<typeof ownOf>>, ctx: Ctx) => Promise<T>) =>
	pi.as(agentOf(session), async (ctx) => act(await ownOf(ctx), ctx));
type Ctx = Parameters<Parameters<TestPi["as"]>[1]>[0];
const ownOf = (ctx: Ctx) => ctx.get(AgentAutomations, {});
const schedule = (session: SessionId, name = "Own") =>
	asAgent(session, async (own, ctx) => (await own.schedule({ ...OWN, name }, ctx)).automation);

it("has an agent wake its own session with its tools, without anybody's approval", async () => {
	const code = `return await tools.edgardo__automations__tools__schedule({ name: "Own", task: "Look again", when: { kind: "clock", time: "09:00", days: ["mon"], zone: "Europe/Madrid" } })`;
	const model = await pi.model("Own", [script(code), "Set.", "Looked."]);
	const session = await pi.makeSession("Own", { model }, pi.place, ana);
	await pi.say(session, "Look every Monday");
	const row = await eventually("the automation", async () => (await pi.list()).find(({ name }) => name === "Own"));
	assert.deepEqual(row.owner, { kind: "agent", session });
	assert.deepEqual(row.target, wake(session));
	await eventually("its answer", async () => (await pi.transcript(session)).includes("Set."));
	await pi.runNow(row.automation);
	assert.equal((await pi.ended(row.automation)).answer, "Looked.");
	assert.match(await pi.transcript(session), /at 09:00 on mon \(Europe\/Madrid\)/);
});

it("keeps an agent to its own session and to what it paused itself", async () => {
	const [first, second] = [await pi.makeSession("First", {}, pi.place, ana), await pi.makeSession("Second", {})];
	const id = await schedule(first);
	const theirs = await pi.make({ target: wake(second) });
	for (const automation of [id, theirs]) {
		await assert.rejects(
			asAgent(second, (own, ctx) => own.pause({ automation }, ctx)),
			/there is no automation/,
		);
		await assert.rejects(
			asAgent(second, (own, ctx) => own.remove({ automation }, ctx)),
			/there is no automation/,
		);
	}
	assert.deepEqual((await asAgent(second, (own, ctx) => own.list({}, ctx))).automations, []);
	await asAgent(first, (own, ctx) => own.pause({ automation: id }, ctx));
	await asAgent(first, (own, ctx) => own.resume({ automation: id }, ctx));
	await pi.onMine(pi.owner, async (mine, ctx) => mine.pause({ automation: id }, ctx));
	await assert.rejects(
		asAgent(first, (own, ctx) => own.resume({ automation: id }, ctx)),
		/[Oo]nly a person resumes/,
	);
	// A person may not turn it into one that starts sessions either: it would run with nobody's rights.
	await assert.rejects(
		pi.onMine(pi.owner, async (mine, ctx) => mine.change({ automation: id, target: fresh(pi.place) }, ctx)),
		/only wakes that session/,
	);
	const soon = new Date(Date.now() + 60_000).toISOString();
	const when = { kind: "once", day: soon.slice(0, 10), time: soon.slice(11, 16), zone: "UTC" } as const;
	await assert.rejects(
		asAgent(first, (own, ctx) => own.schedule({ ...OWN, when }, ctx)),
		/5 minutes|has passed/,
	);
	await pi.onMine(pi.owner, async (mine, ctx) => mine.resume({ automation: id }, ctx));
	for (let made = 1; made < 10; made++) await schedule(first, `Own ${made}`);
	await assert.rejects(schedule(first, "One more"), /10 automations is the most/);
	// Nobody else holds either object.
	await assert.rejects(pi.as(pi.owner, async (ctx) => (await ownOf(ctx)).list({}, ctx)));
	await assert.rejects(pi.as(agentOf(first), async (ctx) => (await ctx.get(Mine, {})).list({}, ctx)));
});

it("shows people their own and those of sessions they may write to, and nobody else's", async () => {
	const session = await pi.makeSession("Shared", {}, pi.place, ana);
	const agents = await schedule(session, "The agent's");
	const mine = await pi.make({ target: fresh(pi.place) });
	const ben = await pi.person("Ben", pi.place);
	const names = async () => (await pi.list(ben)).map(({ automation }) => automation);
	assert.ok((await names()).includes(agents));
	assert.ok(!(await names()).includes(mine));
	const refused = (act: (mine: AutomationId) => Promise<unknown>) =>
		assert.rejects(act(mine), /there is no automation/);
	await refused((automation) => pi.runs(automation, ben));
	await refused((automation) => pi.runNow(automation, ben));
	await refused((automation) => pi.onMine(ben, async (held, ctx) => held.remove({ automation }, ctx)));
	await refused((automation) => pi.onMine(ben, async (held, ctx) => held.change({ automation, task: "Mine" }, ctx)));
	await pi.setRole(ben, pi.place, "viewer");
	assert.ok(!(await names()).includes(agents));
});

it("refuses a person what they couldn't do themselves", async () => {
	const session = await pi.makeSession("Hers", {});
	const vera = await pi.person("Vera", pi.place, "viewer");
	await assert.rejects(pi.make({ target: fresh(pi.place) }, vera), /placeAccess/);
	await assert.rejects(pi.make({ target: wake(session) }, vera), /sessionAccess/);
	const none = { provider: "none", model: "none", thinking: "off" } as never;
	await assert.rejects(
		pi.make({ target: { kind: "new", place: pi.place, location: null, model: none } }),
		/modelGone/,
	);
});

it("has a person approve what goes beyond an agent's session, and makes it theirs, once", async () => {
	const input = { name: "Report", task: "Write it", why: "You asked for it", place: pi.place };
	const code = `return await tools.edgardo__automations__tools__propose({ ...${JSON.stringify(input)}, when: { kind: "every", minutes: 1440 } })`;
	const model = await pi.model("Proposer", [script(code), "Proposed.", "Thanks."]);
	const session = await pi.makeSession("Proposer", { model });
	await pi.say(session, "Have a report written every day");
	const asked = await eventually("the proposal", async () =>
		pi.as(pi.owner, async (ctx) => {
			const { rows } = await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 10 }, ctx);
			return rows.find(({ type }) => type === "edgardo.automations.proposal");
		}),
	);
	assert.ok(!(await pi.list()).some(({ name }) => name === "Report"), "nothing before the approval");
	const { draft } = asked.input as unknown as { draft: Parameters<TestPi["make"]>[0] & typeof DRAFT };
	assert.deepEqual(draft.target, fresh(pi.place));
	const approve = () =>
		pi.onMine(pi.owner, async (mine, ctx) => mine.make({ draft, request: asked.request as RequestId }, ctx));
	const [once, twice] = [await approve(), await approve()];
	assert.deepEqual(once, twice);
	const made = (await pi.list()).filter(({ name }) => name === "Report");
	assert.equal(made.length, 1);
	assert.deepEqual(made[0]!.owner, { kind: "person", person: pi.owner.person });
	assert.ok(made[0]!.nextAt > Date.now() + 23 * HOUR);
	// The proposing agent has no say in it.
	const { automation } = made[0]!;
	await assert.rejects(asAgent(session, (own, ctx) => own.change({ automation, task: "Mine" }, ctx)));
	// What another person approves with a lower role is refused as their own would be.
	const vera = await pi.person("Vera", pi.place, "viewer");
	await assert.rejects(
		pi.onMine(vera, async (mine, ctx) => mine.make({ draft }, ctx)),
		/placeAccess/,
	);
});
