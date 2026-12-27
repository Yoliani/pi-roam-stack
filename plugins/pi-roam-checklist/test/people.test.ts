// People's side on a real server with a session's real worker: who may change the list, and how the agent learns of it.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { until, withTicks } from "@earendil-works/pi-roam/v1";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { ToldEntry } from "../contract.ts";
import { changes, sets, states, testPi } from "./pi.ts";

let pi: Awaited<ReturnType<typeof testPi>>;
before(async () => {
	pi = await testPi();
});
after(() => pi?.close());

const START = sets("Read the code", "Fix the cart", "Run the tests");
const isTold = (entry: EntryRecord) => ToldEntry.is(entry as never);
const answers = (entries: readonly EntryRecord[]) => entries.filter(({ kind }) => kind === "pi.assistant").length;

it("tells the agent of changes once, in the person's words, without waking it", async () => {
	const session = await pi.session("Once", [START, "Reading.", "Fixing."]);
	const said = await pi.say(session, "Go", "Reading.");
	await pi.edit(session, async (own, ctx) => {
		await own.add({ text: "Tell Leo", after: 3 }, ctx);
		await own.tick({ id: 1, done: true }, ctx);
	});
	const now = await pi.until(session, (entries) => entries.some(isTold));
	assert.equal(answers(now), answers(said), "the model was asked nothing");
	const words = JSON.stringify(now.find(isTold)!.model);
	assert.match(words, /<sender[^>]*person/);
	assert.match(words, /I changed the checklist: added 4 .*Tell Leo.* after 3; ticked off 1 .*Read the code/);
	const later = await pi.say(session, "And now?", "Fixing.");
	assert.equal(later.filter(isTold).length, 1, "both in one, and never again");
	assert.ok(later.findIndex(isTold) < later.findLastIndex(({ kind }) => kind === "pi.harness.input"));
});

it("loses nothing when the agent and people change it at once", async () => {
	const session = await pi.session("At once", [
		START,
		"Reading.",
		changes({ id: 1, state: "done", note: "read" }),
		changes({ id: 2, state: "doing" }),
		"Fixing.",
	]);
	await pi.say(session, "Go", "Reading.");
	const leo = await pi.person("Leo", session);
	await Promise.all([
		pi.say(session, "On", "Fixing."),
		...Array.from({ length: 10 }, (_, index) =>
			pi.edit(
				session,
				(own, ctx) => own.add({ text: `Extra ${index}`, after: 3 }, ctx),
				index % 2 ? leo : undefined,
			),
		),
		pi.edit(session, (own, ctx) => own.tick({ id: 3, done: true }, ctx), leo),
	]);
	const { steps } = (await pi.list(session, (list) => list?.steps[1]?.state === "doing"))!;
	assert.equal(new Set(steps.map(({ id }) => id)).size, 13);
	assert.deepEqual(states({ startedAt: 0, ended: false, steps: steps.slice(0, 3) }), [
		"Read the code: done",
		"Fix the cart: doing",
		"Run the tests: done",
	]);
	const told = (await pi.until(session, (entries) => JSON.stringify(entries).split("added ").length > 10))
		.filter(isTold)
		.flatMap((entry) => (entry.data as { edits: { text: string }[] }).edits.map(({ text }) => text));
	assert.equal(told.length, 11);
	assert.equal(new Set(told).size, 11, "each change told once");
});

it("keeps the list and what the agent wasn't told through a restart", async () => {
	const session = await pi.session("Restart", [START, "Reading.", "Fixing."]);
	await pi.say(session, "Go", "Reading.");
	await pi.edit(session, (own, ctx) => own.remove({ id: 3 }, ctx));
	// Before the second is over in which more changes are gathered.
	await pi.restart();
	assert.deepEqual(states(await pi.list(session, (list) => list !== null)), [
		"Read the code: doing",
		"Fix the cart: todo",
	]);
	const later = await pi.say(session, "Go on", "Fixing.");
	assert.equal(later.filter(isTold).length, 1);
	assert.ok(later.findIndex(isTold) < later.findLastIndex(({ kind }) => kind === "pi.harness.input"));
});

it("shows a person who may only look the list, and nothing to change it with", async () => {
	const session = await pi.session("Look", [START, "Reading."]);
	await pi.say(session, "Go", "Reading.");
	const eva = await pi.person("Eva", session, "viewer");
	await pi.as(eva, session, async (own, ctx) => {
		assert.equal((await until(withTicks(own, "read")!.list, (list) => list !== null, ctx))!.steps.length, 3);
		assert.ok(withTicks(own, "send") === undefined);
	});
	const out = await pi.person("Out", undefined);
	await assert.rejects(pi.as(out, session, async (own) => withTicks(own, "read")!.list.value));
});
