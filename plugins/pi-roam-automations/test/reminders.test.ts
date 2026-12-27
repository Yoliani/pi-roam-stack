// A person's reminders on a real server: when they are due, what ends or puts them off, whose they are, and what agents
// may set. The server's clock is moved on, never waited for, but in the one case about its timer.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { Request, RequestInbox, type SessionId, sessionOf, until } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { AgentReminders, REMINDERS_MAX, type ReminderRow } from "../reminder.ts";
import { ReminderStore } from "../reminder-store.ts";
import { DAYS, nextTime, type ReminderWhen } from "../when.ts";
import { clock, eventually, fresh, HOUR, MINUTE, script, type TestPi, testPi } from "./pi.ts";

let pi: TestPi;
beforeEach(async () => {
	pi = await testPi();
});
afterEach(async () => {
	const errors = [...pi.server().errors];
	await pi.close();
	assert.deepEqual(errors, []);
});

type Who = Parameters<TestPi["reminders"]>[0];
const DAY = 24 * HOUR;

/** The wall clock in UTC `ms` from now, to the minute. */
const inUtc = (ms: number) => new Date(Date.now() + ms).toISOString();
const once = (ms: number): ReminderWhen => ({
	kind: "once",
	day: inUtc(ms).slice(0, 10),
	time: inUtc(ms).slice(11, 16),
	zone: "UTC",
});
const daily = (ms: number): ReminderWhen => ({
	kind: "clock",
	time: inUtc(ms).slice(11, 16),
	days: [...DAYS],
	zone: "UTC",
});
const only = async (who?: Who): Promise<ReminderRow> => {
	const rows = await pi.reminders(who);
	assert.equal(rows.length, 1);
	return rows[0]!;
};
const done = ({ reminder, at }: ReminderRow, who: Who = pi.owner) =>
	pi.onReminders(who!, (mine, ctx) => mine.done({ reminder, at }, ctx));
const snooze = ({ reminder, at }: ReminderRow, until: "hour" | { tomorrowIn: string } = "hour", who: Who = pi.owner) =>
	pi.onReminders(who!, (mine, ctx) => mine.snooze({ reminder, at, until }, ctx));
/** Within a minute of `ms` from now. */
const near = (at: number, ms: number) =>
	assert.ok(Math.abs(at - Date.now() - ms) <= MINUTE, `${new Date(at).toISOString()} isn't ${ms} ms from now`);

it("comes once, stays through restarts until it is dealt with, and starts nothing", async () => {
	await pi.remind("Call the bank", once(2 * HOUR));
	assert.equal((await only()).due, false);
	await pi.restart();
	const before = await only();
	assert.deepEqual([before.due, before.text, before.from], [false, "Call the bank", null]);
	clock.forward(2 * HOUR);
	const due = await only();
	assert.deepEqual([due.due, due.at, due.dueAt], [true, before.at, before.at]);
	await pi.restart();
	assert.deepEqual(await only(), due);
	assert.deepEqual(await pi.sessionsIn(), []);
	await done(due);
	assert.deepEqual(await pi.reminders(), []);
});

it("shows what was missed while Pi was off as one, with the time it was first due", async () => {
	await pi.remind("Water the plants", daily(HOUR));
	const first = (await only()).at;
	await pi.whileOff(() => clock.forward(4 * DAY));
	const row = await only();
	assert.deepEqual([row.due, row.dueAt], [true, first]);
	// Not dealt with for another day: still that one.
	clock.forward(DAY);
	assert.deepEqual(await only(), row);
	await done(row);
	const next = await only();
	assert.deepEqual([next.due, next.at, next.dueAt], [false, first + 5 * DAY, first + 5 * DAY]);
});

it("comes back in an hour, or tomorrow at nine, as the one it was", async () => {
	await pi.remind("Call the bank", once(HOUR));
	clock.forward(HOUR + 5 * MINUTE);
	const first = await only();
	await snooze(first);
	const off = await only();
	assert.deepEqual([off.due, off.dueAt], [false, first.dueAt]);
	near(off.at, HOUR);
	await pi.restart();
	clock.forward(HOUR);
	const again = await only();
	assert.equal(again.due, true);
	await snooze(again, { tomorrowIn: "Asia/Tokyo" });
	const morning = await only();
	const tokyo = new Intl.DateTimeFormat("en-GB", {
		timeZone: "Asia/Tokyo",
		dateStyle: "short",
		timeStyle: "short",
	});
	assert.match(tokyo.format(morning.at), /, 09:00$/);
	assert.ok(morning.at > Date.now() + 9 * HOUR - MINUTE && morning.at <= Date.now() + 33 * HOUR);
	assert.equal(morning.dueAt, first.dueAt);
});

it("puts a repeating one off no longer than until it comes anyway", async () => {
	await pi.remind("Stand up", daily(HOUR));
	const at = (await only()).at;
	// Half an hour before the next.
	clock.forward(DAY + HOUR / 2);
	await snooze(await only());
	const next = await only();
	assert.deepEqual([next.at, next.dueAt], [at + DAY, at]);
	clock.forward(HOUR);
	await done(await only());
	assert.equal((await only()).dueAt, at + 2 * DAY);
});

it("takes the first press when two devices press at once", async () => {
	await pi.remind("Stand up", daily(HOUR));
	clock.forward(2 * HOUR);
	const seen = await only();
	await Promise.all([done(seen), done(seen)]);
	const next = await only();
	assert.equal(next.at, nextTime(seen.when, seen.at, Date.now()), "one occurrence ended, not two");
	// Late, from a page that still shows it.
	await snooze(seen);
	await done(seen);
	assert.deepEqual(await only(), next);
	await done(next);
	assert.deepEqual(await only(), next, "not due yet");

	const single = await pi.remind("Call the bank", once(HOUR));
	clock.forward(2 * HOUR);
	const row = (await pi.reminders()).find(({ reminder }) => reminder === single)!;
	await Promise.all([done(row), snooze(row)]);
	const after = (await pi.reminders()).filter(({ reminder }) => reminder === single);
	assert.ok(after.length === 0 || !after[0]!.due, "one of the two, whole");
});

it("tells the pages when one comes due, by itself", async () => {
	await pi.remind("Call the bank", once(HOUR));
	const { at } = await only();
	await pi.onReminders(pi.owner, async (mine, ctx) => {
		const before = await until(mine.revision, () => true, ctx);
		clock.forward(at - Date.now() - 1_500);
		await pi.asServer(async (root) => (await root.get(ReminderStore, {})).look({}, root));
		assert.equal(await until(mine.revision, () => true, ctx), before);
		await until(mine.revision, (now) => now > before, within("the news", ctx));
	});
	assert.equal((await only()).due, true);
});

it("shows and changes nobody else's", async () => {
	const ben = await pi.person("Ben", pi.root, "admin");
	const reminder = await pi.remind("Call the bank", once(HOUR));
	clock.forward(2 * HOUR);
	const row = await only();
	assert.deepEqual(await pi.reminders(ben), []);
	await done(row, ben);
	await snooze(row, "hour", ben);
	await assert.rejects(
		pi.onReminders(ben, (mine, ctx) => mine.remove({ reminder }, ctx)),
		/there is no reminder/,
	);
	await assert.rejects(
		pi.onReminders(ben, (mine, ctx) => mine.change({ reminder, text: "Mine" }, ctx)),
		/there is no reminder/,
	);
	assert.deepEqual(await only(), row);
	const session = await pi.makeSession("Desk", {});
	await assert.rejects(pi.reminders({ kind: "worker", session }));
});

it("changes its words without losing that it is due, and starts anew with another time", async () => {
	const reminder = await pi.remind("  Call\nthe bank ", daily(HOUR));
	assert.equal((await only()).text, "Call the bank");
	clock.forward(2 * HOUR);
	const { when, dueAt } = await only();
	const change = (fields: object) =>
		pi.onReminders(pi.owner, (mine, ctx) => mine.change({ reminder, ...fields }, ctx));
	await change({ text: "Call the insurance", when });
	assert.deepEqual(
		[(await only()).text, (await only()).due, (await only()).dueAt],
		["Call the insurance", true, dueAt],
	);
	await change({ when: once(3 * HOUR) });
	assert.equal((await only()).due, false);
	await assert.rejects(change({ when: once(-HOUR) }), /has passed/);
	await assert.rejects(change({ text: " \n " }), /needs words/);
	await assert.rejects(pi.remind("X", { ...once(HOUR), zone: "Nowhere" } as ReminderWhen), /no time zone/);
});

it("holds a sensible number of them", async () => {
	for (let made = 0; made < REMINDERS_MAX; made++) await pi.remind(`R${made}`, once(HOUR));
	await assert.rejects(pi.remind("One more", once(HOUR)), /100 reminders/);
	const ben = await pi.person("Ben", pi.place);
	await pi.remind("His", once(HOUR), ben);
});

const agentOf = (session: SessionId) => ({ kind: "worker", session }) as const;
type Ctx = Parameters<Parameters<TestPi["as"]>[1]>[0];
const agents = (ctx: Ctx) => ctx.get(AgentReminders, {});
const asAgent = <T>(session: SessionId, act: (own: Awaited<ReturnType<typeof agents>>, ctx: Ctx) => Promise<T>) =>
	pi.as(agentOf(session), async (ctx) => act(await agents(ctx), ctx));
const listed = async (session: SessionId) => (await asAgent(session, (own, ctx) => own.list({}, ctx))).reminders;
const call = (text: string) =>
	script(
		`return await tools.edgardo__automations__tools__remind_person(${JSON.stringify({ text, when: once(2 * DAY) })})`,
	);
const waiting = (who = pi.owner) =>
	pi.as(who, async (ctx) => {
		const { rows } = await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 10 }, ctx);
		return rows.filter(({ type }) => type === "edgardo.automations.reminder-proposal");
	});
const send = (session: SessionId, author: object, text: string) =>
	pi.asServer(async (ctx) =>
		(await ctx.get(SessionControl, { session })).send({ text, author, requestId: text } as never, ctx),
	);
const said = (session: SessionId, text: string) =>
	eventually(text, async () => (await pi.transcript(session)).includes(text));

it("has an agent set one for the person who asks, whoever began the session, and see only its own", async () => {
	const [ana, ben] = [await pi.person("Ana", pi.place), await pi.person("Ben", pi.place)];
	const model = await pi.model("Desk", [call("Call the \u202Ebank"), "It is set."]);
	const session = await pi.makeSession("Desk", { model }, pi.place, ana);
	await send(session, { kind: "person", person: ben.person, name: "Ben" }, "Remind me to call the bank");
	await said(session, "It is set.");
	assert.deepEqual(await pi.reminders(ana), []);
	const row = await only(ben);
	assert.deepEqual([row.text, row.from], ["Call the \u202Ebank", { session, state: "here" }]);
	assert.deepEqual(await waiting(ben), []);
	// It wakes nobody, so nothing keeps its session from being archived.
	assert.deepEqual(await pi.store((store, ctx) => store.woken({ sessions: [session] }, ctx)), []);

	await pi.remind("Private", once(HOUR), ben);
	assert.deepEqual(
		(await listed(session)).map(({ reminder }) => reminder),
		[row.reminder],
	);
	const other = await pi.makeSession("Other", {}, pi.place, ben);
	assert.deepEqual(await listed(other), []);
	await assert.rejects(
		asAgent(other, (own, ctx) => own.remove({ reminder: row.reminder }, ctx)),
		/there is no reminder/,
	);
	// Once its person changed it, it is theirs alone.
	await pi.onReminders(ben, (mine, ctx) => mine.change({ reminder: row.reminder, text: "Call my bank" }, ctx));
	assert.deepEqual(await listed(session), []);
	await assert.rejects(
		asAgent(session, (own, ctx) => own.remove({ reminder: row.reminder }, ctx)),
		/there is no reminder/,
	);
	const draft = { text: "Another", when: once(HOUR) };
	const { set } = await asAgent(session, (own, ctx) => own.remind({ draft, asker: ben.person }, ctx));
	await asAgent(session, (own, ctx) => own.remove({ reminder: set!.reminder }, ctx));
	assert.equal((await pi.reminders(ben)).length, 2);
	// A person who has nothing to do with the session can't have asked there.
	const eve = await pi.person("Eve", pi.place, "viewer");
	assert.equal((await asAgent(session, (own, ctx) => own.remind({ draft, asker: eve.person }, ctx))).set, null);
});

/** A session made by `by`, no person. */
const sessionBy = (by: object, model: object) =>
	pi.asServer(async (ctx) => {
		const made = { workspace: pi.place, name: "Desk", input: { model }, by } as never;
		return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace);
	});

it("sets one at once in the owner's own session, and tells the agent what and when", async () => {
	const model = await pi.model("Desk", [call("Call the bank"), "It is set."]);
	const session = await pi.makeSession("Desk", { model });
	await pi.say(session, "Remind me to call the bank");
	await said(session, "It is set.");
	const row = await only();
	assert.deepEqual([row.text, row.due, row.from], ["Call the bank", false, { session, state: "here" }]);
	assert.deepEqual(await waiting(), []);
	assert.ok(row.when.kind === "once");
	const answer = (await pi.transcript(session)).replaceAll("\\", "");
	assert.match(answer, /"kind":\s*"set"/);
	assert.match(answer, /"text":\s*"Call the bank"/);
	assert.ok(answer.includes(`once on ${row.when.day} at ${row.when.time} (UTC)`));
});

it("asks with a card when a captain wrote last to its crew, and makes it the presser's, once, without waking the agent", async () => {
	const ben = await pi.person("Ben", pi.place);
	const model = await pi.model("Desk", [call("Call the bank"), "I asked you.", "Woken."]);
	const captain = await pi.makeSession("Captain", {});
	const session = await sessionBy({ kind: "agent", session: captain }, model);
	await send(session, { kind: "agent", session: captain, name: "Captain" }, "Remind them to call the bank");
	await said(session, "I asked you.");
	assert.deepEqual(await pi.reminders(), []);
	const [asked] = await waiting();
	const input = asked!.input as unknown as { draft: { text: string; when: ReminderWhen }; session: SessionId };
	assert.equal(input.session, session);
	const accept = (who: Who = pi.owner) =>
		pi.onReminders(who!, (mine, ctx) =>
			mine.make({ draft: input.draft, proposed: { request: asked!.request, session } }, ctx),
		);
	// It waited past its time: then it is due at once.
	clock.forward(3 * DAY);
	const [first, second] = [await accept(), await accept()];
	assert.deepEqual(first, second);
	await assert.rejects(accept(ben), /already approved/);
	await pi.as(pi.owner, async (ctx) => {
		await (await ctx.get(Request, { request: asked!.request })).answer!({ answer: first }, ctx);
	});
	const row = await only();
	assert.deepEqual([row.due, row.from], [true, { session, state: "here" }]);
	assert.equal((await listed(session)).length, 1);
	await new Promise((wait) => setTimeout(wait, 2_000));
	assert.doesNotMatch(await pi.transcript(session), /Woken/);
});

it("asks when a plugin wrote last, and sets it once a person did, in a session an automation started", async () => {
	const model = await pi.model("Desk", [call("One"), "First.", call("Two"), "Second."]);
	await pi.defaults(["Unused."]);
	const automation = await pi.make({ target: { ...fresh(pi.place), model } as ReturnType<typeof fresh> });
	await pi.runNow(automation);
	// Its card asks a person, so the run waits.
	const { session } = await eventually("the card", async () => {
		const [run] = await pi.runs(automation);
		return run?.state === "waiting" && run;
	});
	assert.deepEqual(await pi.reminders(), []);
	assert.equal((await waiting()).length, 1);
	await pi.say(session!, "Remind me too");
	await said(session!, "Second.");
	assert.equal((await only()).text, "Two");
	assert.equal((await waiting()).length, 1);
});

it("asks those who may write there when the one who wrote last may not", async () => {
	const [ben, vera] = [await pi.person("Ben", pi.place), await pi.person("Vera", pi.place, "viewer")];
	const model = await pi.model("Desk", [call("Call the bank"), "I asked."]);
	const session = await pi.makeSession("Desk", { model }, pi.place, ben);
	// As one whose role was taken back while the agent worked.
	await send(session, { kind: "person", person: vera.person, name: "Vera" }, "Remind me to call the bank");
	await said(session, "I asked.");
	for (const who of [vera, ben, pi.owner]) assert.deepEqual(await pi.reminders(who), []);
	assert.equal((await waiting(ben)).length, 1);
	assert.deepEqual(await waiting(vera), []);
});

it("keeps coming when its session is archived or gone, and says so", async () => {
	const ben = await pi.person("Ben", pi.place);
	const session = await pi.makeSession("Desk", {}, pi.place, await pi.person("Ana", pi.place));
	const draft = { text: "Call the bank", when: once(HOUR) };
	await asAgent(session, (own, ctx) => own.remind({ draft, asker: ben.person }, ctx));
	await pi.archive(session, true);
	clock.forward(2 * HOUR);
	const row = await only(ben);
	assert.deepEqual([row.due, row.from], [true, { session, state: "archived" }]);
	await pi.archive(session, false);
	assert.equal((await only(ben)).from?.state, "here");
	await pi.setRole(ben, pi.place, "none");
	assert.equal((await only(ben)).from?.state, "hidden");
	await pi.delete(session);
	assert.equal((await only(ben)).from?.state, "gone");
	await done(await only(ben), ben);
	assert.deepEqual(await pi.reminders(ben), []);
});
