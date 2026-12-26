// Archiving by hand, Undo, the history and the rule, on a real server with real session workers.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { epochNow, type SessionId } from "@earendil-works/pi-roam/v1";
import { clock, commands, DAY, eventually, type TestPi, testPi } from "./pi.ts";

let pi: TestPi;
beforeEach(async () => {
	pi = await testPi();
});
afterEach(async () => {
	const errors = [...pi.server().errors].map((error) => String((error as { error?: unknown }).error ?? error));
	await pi.close();
	assert.deepEqual(errors, []);
});

const archivedOf = async (sessions: readonly SessionId[]) => Promise.all(sessions.map(pi.archived));
const restore = (what: object, who = pi.owner) => pi.onMine(who, (mine, ctx) => mine.restore(what as never, ctx));

it("archives those ticked, and Undo restores exactly those", async () => {
	const [a, b, c] = [await pi.session("A"), await pi.session("B"), await pi.session("C")];
	const [first] = [await pi.archive([c])];
	assert.equal(first.archived, 1);
	const job = await pi.archive([a, b]);
	assert.deepEqual([job.archived, job.looked, job.left], [2, 2, []]);
	assert.deepEqual(await archivedOf([a, b, c]), [true, true, true]);
	assert.deepEqual((await restore({ kind: "batch", batch: job.batch })).restored.toSorted(), [a, b].toSorted());
	assert.deepEqual(await archivedOf([a, b, c]), [false, false, true]);
	const { rows, count } = await pi.history();
	assert.equal(count, 1);
	assert.deepEqual(rows.map(({ name, by, restoredAt }) => [name, by, restoredAt > 0]).toSorted(), [
		["A", "hand", true],
		["B", "hand", true],
		["C", "hand", false],
	]);
});

it("lists a project's sessions alone, and one restored through Pi's own Archive as restored", async () => {
	const other = await pi.project("docs");
	const here = await pi.session("Here");
	const there = await pi.session("There", other);
	const names = (await pi.look({ kind: "place", place: other })).map(({ name }) => name);
	assert.deepEqual(names, ["There"]);
	assert.deepEqual((await pi.archive([here, there])).left, []);
	await pi.setArchived(here, false);
	const { rows, count } = await pi.history();
	assert.equal(count, 1);
	assert.ok(rows.find(({ name }) => name === "Here")!.restoredAt > 0);
});

it("shows and restores nobody else's archives, and hides names from who lost the place", async () => {
	const ben = await pi.person("Ben", pi.place);
	const session = await pi.session("Secret");
	const { archived, left } = await pi.archive([session], [], ben);
	assert.deepEqual([archived, left], [1, []]);
	assert.deepEqual((await pi.history()).rows, []);
	assert.equal((await pi.history(ben)).rows[0]!.name, "Secret");
	await pi.setRole(ben, pi.place, "none");
	assert.deepEqual(await pi.history(ben), { rows: [], more: false, count: 0 });
	assert.deepEqual(await restore({ kind: "sessions", sessions: [session] }, ben), { restored: [], refused: 1 });
	assert.equal(await pi.archived(session), true);
});

it("settles after a restart what was cut off, and tries nothing again", async () => {
	const [done, not] = [await pi.session("Done"), await pi.session("Not")];
	for (const session of [done, not])
		await pi.store((store, ctx) =>
			store.begin(
				{
					person: pi.owner.person,
					session,
					at: epochNow(),
					name: "x",
					place: pi.place,
					by: "hand",
					batch: "b",
					idle: 0,
				},
				ctx,
			),
		);
	await pi.setArchived(done, true);
	await pi.restart();
	await eventually("settled", async () => (await pi.store((store, ctx) => store.unsettled({}, ctx))).length === 0);
	assert.deepEqual(await archivedOf([done, not]), [true, false]);
	assert.deepEqual(
		(await pi.history()).rows.map(({ session }) => session),
		[done],
	);
});

describe("the rule", () => {
	it("is off until its person turns it on, and archives only what is old enough, where they said", async () => {
		const other = await pi.project("docs");
		const [here, there] = [await pi.session("Here"), await pi.session("There", other)];
		clock.forward(30 * DAY);
		await pi.tick();
		assert.equal((await pi.rule()).on, false);
		assert.deepEqual(await archivedOf([here, there]), [false, false]);
		const preview = await pi.onMine(pi.owner, (mine, ctx) => mine.preview({ days: 7, places: [pi.place] }, ctx));
		assert.deepEqual([preview.rows.map(({ name }) => name), preview.left], [["Here"], []]);
		assert.deepEqual(await archivedOf([here, there]), [false, false], "a preview archives nothing");
		const young = await pi.session("Young");
		await pi.turnOn({ days: 7, places: [pi.place] });
		await pi.tick();
		assert.equal(await pi.archived(here), true);
		assert.equal(await pi.archived(there), false);
		assert.equal(await pi.archived(young), false);
		const { rows } = await pi.history();
		assert.ok(rows.every(({ by, idle }) => by === "rule" && idle >= 29 * DAY));
	});

	it("gives a session all its days again once it came back, and stops when turned off", async () => {
		const [a, b] = [await pi.session("A"), await pi.session("B")];
		await pi.turnOn();
		clock.forward(8 * DAY);
		await pi.tick();
		assert.deepEqual(await archivedOf([a, b]), [true, true]);
		await restore({ kind: "sessions", sessions: [a] });
		await pi.setArchived(b, false);
		await pi.tick();
		clock.forward(6 * DAY);
		await pi.tick();
		assert.deepEqual(await archivedOf([a, b]), [false, false]);
		clock.forward(2 * DAY);
		await pi.onMine(pi.owner, async (mine, ctx) => void (await mine.turnOff({}, ctx)));
		await pi.tick();
		assert.deepEqual(await archivedOf([a, b]), [false, false]);
		await pi.turnOn();
		await pi.tick();
		assert.deepEqual(await archivedOf([a, b]), [true, true]);
	});

	it("holds after a restart", async () => {
		const session = await pi.session("A");
		await pi.turnOn({ days: 3, places: null });
		await pi.restart();
		assert.deepEqual([(await pi.rule()).on, (await pi.rule()).days], [true, 3]);
		clock.forward(4 * DAY);
		await pi.tick();
		assert.equal(await pi.archived(session), true);
	});
});

it("archives nothing by a rule beside a plugin that doesn't say what it wakes, and says so", async () => {
	await pi.close();
	pi = await testPi({ speaks: false });
	const session = await pi.session("A");
	await pi.turnOn();
	clock.forward(10 * DAY);
	await pi.tick();
	assert.equal(await pi.archived(session), false);
	assert.equal((await pi.rule()).trouble, "unsure");
	assert.equal((await pi.archive([session], ["unsure"])).archived, 1, "by hand it goes, once its person agrees");
});

it("leaves a session with a command running in the background, by hand too, and any while Shell doesn't answer", async () => {
	await pi.close();
	pi = await testPi({ hasShell: true });
	const [busy, free, later] = [await pi.session("Busy"), await pi.session("Free"), await pi.session("Later")];
	commands.sessions.add(busy);
	assert.deepEqual(await pi.why(busy), ["working"]);
	assert.deepEqual((await pi.archive([busy], ["working"])).left[0]?.why, ["working"]);
	await pi.turnOn();
	clock.forward(10 * DAY);
	await pi.tick();
	assert.deepEqual([await pi.archived(busy), await pi.archived(free)], [false, true]);
	await pi.setArchived(later, false);
	commands.sessions.clear();
	commands.fails = true;
	assert.deepEqual(await pi.why(later), ["unsure"]);
	assert.deepEqual((await pi.archive([later])).left[0]?.why, ["unsure"]);
	clock.forward(10 * DAY);
	await pi.tick();
	assert.deepEqual([await pi.archived(busy), await pi.archived(later)], [false, false]);
	commands.fails = false;
	// The one restored has all its days before it again.
	clock.forward(10 * DAY);
	await pi.tick();
	assert.deepEqual([await pi.archived(busy), await pi.archived(later)], [true, true]);
});
