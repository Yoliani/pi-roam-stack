// Sessions a person snoozed in the Machines sidebar: their rule leaves them, a list says so, and nobody else hears of it.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { type SessionId, Workspace, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { AgentTidy } from "../own.ts";
import { clock, DAY, type TestPi, testPi } from "./pi.ts";

let pi: TestPi;
/** Errors the case expects, by a part of their words. */
let expected: RegExp | undefined;
afterEach(async () => {
	const errors = [...pi.server().errors].map((error) => JSON.stringify(error, Object.getOwnPropertyNames(error)));
	await pi.close();
	assert.deepEqual(
		errors.filter((error) => expected?.test(error) !== true),
		[],
	);
	expected = undefined;
});
const archived = (sessions: readonly SessionId[]) => Promise.all(sessions.map(pi.archived));
const row = async (session: SessionId, who = pi.owner) =>
	(await pi.look({ kind: "all" }, who)).find((each) => each.session === session);

it("the rule leaves one snoozed, back or long past its time; a person may archive it all the same", async () => {
	pi = await testPi({ sidebar: "0.7.0" });
	const make = (name: string) => pi.session(name);
	const [plain, later, needed, back, passed, odd] = [
		await make("Plain"),
		await make("Later"),
		await make("Needed"),
		await make("Back"),
		await make("Passed"),
		await make("Odd"),
	];
	const until = Date.now() + 90 * DAY;
	await pi.snooze(later, until);
	await pi.snooze(needed, 0);
	await pi.snooze(back, 0, pi.owner, { kind: "back", why: "answer" });
	// No page saw its time pass.
	await pi.snooze(passed, Date.now() + 1);
	await pi.snooze(odd, 0, pi.owner, "of a later version");
	await pi.turnOn();
	clock.forward(30 * DAY);
	const preview = await pi.onMine(pi.owner, (mine, ctx) => mine.preview({ days: 7, places: null }, ctx));
	assert.deepEqual(
		preview.rows.map(({ name }) => name),
		["Plain"],
	);
	await pi.tick();
	assert.deepEqual(await archived([plain, later, needed, back, passed, odd]), [
		true,
		false,
		false,
		false,
		false,
		false,
	]);
	assert.equal((await pi.rule()).trouble, "");
	assert.deepEqual([(await row(later))?.why, (await row(later))?.until], [["snoozed"], until]);
	assert.equal((await row(needed))?.until, 0);
	assert.deepEqual((await row(back))?.why, ["back"]);
	assert.deepEqual([(await row(odd))?.why, (await row(odd))?.until], [["snoozed"], undefined]);
	assert.deepEqual((await pi.archive([later])).left[0]?.why, ["snoozed"]);
	assert.equal((await pi.archive([later], ["snoozed"])).archived, 1);
	// Agreed to while it was snoozed; it came back since.
	assert.deepEqual((await pi.archive([back], ["snoozed"])).left[0]?.why, ["back"]);
});

it("counts the days from its return, not from before the snooze", async () => {
	pi = await testPi({ sidebar: "0.7.0" });
	const session = await pi.session("Later");
	await pi.turnOn();
	await pi.snooze(session, Date.now() + 20 * DAY);
	clock.forward(20 * DAY);
	await pi.snooze(session, 0, pi.owner, { kind: "back", why: "time" });
	await pi.tick();
	await pi.opened(session);
	clock.forward(6 * DAY);
	await pi.tick();
	assert.equal(await pi.archived(session), false, "26 days since anything new, 6 since it was back");
	clock.forward(2 * DAY);
	await pi.tick();
	assert.equal(await pi.archived(session), true);
});

it("reads the marks also where every session is snoozed, or none is there", async () => {
	pi = await testPi({ sidebar: "0.7.0" });
	await pi.turnOn();
	await pi.tick();
	assert.equal((await pi.rule()).trouble, "");
	const only = await pi.session("Only");
	await pi.snooze(only, 0);
	await pi.tick();
	assert.equal((await pi.rule()).trouble, "");
	assert.deepEqual(await pi.why(only), ["snoozed"]);
});

it("changes nothing without the sidebar, or with one that doesn't snooze yet", async () => {
	for (const sidebar of [undefined, "0.6.0"] as const) {
		pi = await testPi(sidebar === undefined ? {} : { sidebar });
		const session = await pi.session("Old");
		if (sidebar !== undefined) await pi.snooze(session, 0);
		assert.deepEqual(await pi.why(session), []);
		await pi.turnOn();
		clock.forward(10 * DAY);
		await pi.tick();
		assert.equal(await pi.archived(session), true);
		if (sidebar === undefined) await pi.close();
	}
});

it("archives nothing by the rule while the marks can't be read, and says why", async () => {
	pi = await testPi({ sidebar: "broken" });
	expected = /edgardo\.tidy\.by-snooze does not resolve/;
	const session = await pi.session("Old");
	assert.deepEqual(await pi.why(session), ["snoozeUnsure"]);
	await pi.turnOn();
	clock.forward(10 * DAY);
	await pi.tick();
	assert.equal(await pi.archived(session), false);
	assert.equal((await pi.rule()).trouble, "snoozes");
	assert.equal((await pi.archive([session], ["snoozeUnsure"])).archived, 1);
});

it("heeds only the person's own snoozes, and tells neither another person nor an agent of them", async () => {
	pi = await testPi({ sidebar: "0.7.0" });
	const ben = await pi.person("Ben", pi.place);
	const [agent, theirs] = [await pi.session("Agent"), await pi.session("Shared")];
	await pi.snooze(theirs, Date.now() + 90 * DAY, ben);
	await pi.snooze(agent, 0);
	assert.deepEqual((await row(theirs, ben))?.why, ["snoozed"]);
	assert.deepEqual([(await row(theirs))?.why, (await row(theirs))?.until], [[], undefined]);
	await pi.as(pi.owner, async (ctx) => {
		const share = withTicks(await ctx.get(Workspace, { workspace: pi.place as WorkspaceId }), "share")!;
		await share.setRole({ party: { kind: "agent", session: agent }, role: "viewer" }, ctx);
	});
	const told = await pi.asServer((ctx) =>
		pi
			.server()
			.host.root(async (own) => (await own.get(AgentTidy, {})).list({ place: null, idleDays: 0 }, own), ctx, {
				principal: { kind: "worker", session: agent } as never,
			}),
	);
	assert.deepEqual(
		told.sessions.map(({ name, why }) => [name, why]),
		[["Shared", []]],
	);
	assert.doesNotMatch(JSON.stringify(told), /snooze|until/i);
	// Ben's rule leaves what he snoozed. The owner's goes by the owner's marks alone, as with pins, and says nothing of his.
	await pi.turnOn({ days: 7, places: null }, ben);
	clock.forward(10 * DAY);
	await pi.tick();
	assert.equal(await pi.archived(theirs), false);
	await pi.turnOn();
	await pi.tick();
	assert.equal(await pi.archived(theirs), true);
	assert.doesNotMatch(JSON.stringify(await pi.history()), /snooze/i);
});
