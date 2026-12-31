// The lock on what a captain does with a guest's message, on a whole throwaway Pi: a command that would write a file is
// refused or not, seen by whether the file is there. The model waits in the middle of its run while the test does what
// may happen meanwhile.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { after, before, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type Reference,
	type SessionId,
	type ThingId,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer, person } from "@earendil-works/pi-roam/v1/testing";
import { lockHooks, READS } from "../chat/lock.ts";
import { type GuestKind, GuestLetter, MAY_NOTHING, Seats } from "../contract.ts";
import type { GuestsContext } from "../plugin.ts";
import { Desk } from "../server/desk.ts";
import { silence } from "./fakes/captains/contract.ts";
import {
	answersIn,
	COUNTED,
	conversationOf,
	eventually,
	letterAnswersIn,
	lettersIn,
	REAL,
	type TestPi,
	testPi,
} from "./pi.ts";

let pi: TestPi;
before(async () => {
	pi = await testPi();
});
after(() => pi.close());

type At = Parameters<TestPi["guest"]>[2];
const configured = (it: Reference<typeof GuestKind.contract>) => withTicks(it, "configure")!;
const setUp = <T>(
	guest: ThingId,
	act: (it: ReturnType<typeof configured>, ctx: GuestsContext) => Promise<T>,
	at: At = {},
) => pi.guest(guest, (it, ctx) => act(configured(it), ctx), at);
const setLock = (guest: ThingId, on: boolean, at?: At) => setUp(guest, (it, ctx) => it.setLock({ on }, ctx), at);
const pick = (guest: ThingId, captain: WorkspaceId, at?: At) =>
	setUp(guest, (it, ctx) => it.pick({ captain, on: true }, ctx), at);
const choices = async (guest: ThingId, at?: At) => (await setUp(guest, (it, ctx) => it.captains({}, ctx), at))!;
const passes = async (key: string) =>
	new Map(
		(await pi.use(key, "pi_captains")).split("\n").map((line) => {
			const [pass, name] = line.split(/[ :]+/);
			return [name!, pass!] as const;
		}),
	);
let guests = 0;
/** A guest that may write to these captains, by its names for them. */
async function guestFor(...captains: { readonly captain: WorkspaceId; readonly name: string }[]) {
	const guest = await pi.makeGuest(`Guest${++guests}`);
	await setUp(guest.guest, (it, ctx) => it.setWrites({ on: true }, ctx));
	for (const { captain } of captains) await pick(guest.guest, captain);
	const names = await passes(guest.key);
	const tell = (name = captains[0]!.name, text = "Please do it") =>
		pi.use(guest.key, "pi_tell_captain", { captain: names.get(name) ?? "", text });
	return { ...guest, tell };
}
const HAS_IT = /^The captain has it/;
let files = 0;
/** A command that writes a file, and whether it did. */
function act() {
	const file = join(pi.base, `file-${++files}`);
	return {
		direct: callAnswer("bash", { command: `touch ${file}` }),
		nested: callAnswer("codemode", {
			code: `const docs = await tools.pi__docs__tools__list({}).then(() => "docs read", String);
const done = await tools.bash({ command: "touch ${file}" }).then(JSON.stringify, String);
return docs + " / " + done`,
		}),
		did: () => existsSync(file),
	};
}
const answerIt = callAnswer("codemode", {
	code: `return await tools.edgardo__guests__guest__answer({ message: "$LETTER", text: "I ask first" })`,
});
const text = (value: unknown) => JSON.stringify(value);
const REFUSED = /refused, nothing was done/;
const done = (chat: SessionId, answers: number) => pi.entries(chat, (all) => answersIn(all) === answers);
/** Puts another agent's, or a plugin's, words into a run under way. */
const steer = (chat: SessionId, author: object) =>
	pi.asServer(async (ctx) => {
		const control = await ctx.get(SessionControl, { session: chat });
		await control.send({ text: "Report", author, requestId: uuidv7(), whenBusy: "steer" } as never, ctx);
	});

it("lets a captain read and answer in a run a guest started, and refuses the rest, in a script too", async () => {
	const [one, two] = [act(), act()];
	const data = await pi.makeCaptain("Data", [one.direct, two.nested, answerIt, "Shall I do it?", one.direct, "Done"]);
	const guest = await guestFor(data);
	assert.match(await guest.tell(), HAS_IT);
	const all = await done(data.chat, 4);
	assert.ok(!one.did() && !two.did());
	const results = all.filter(({ kind }) => kind === "pi.tool-result").map(text);
	assert.match(results[0]!, REFUSED);
	assert.match(results[0]!, /ask your person here in your last words/);
	assert.match(results[1]!, /docs read \/ .*refused, nothing was done/);
	assert.deepEqual(letterAnswersIn(all), ["I ask first"]);
	assert.match(text(lettersIn(all)[0]!.model), /In this run you can only read and answer it/);
	await pi.say(data.chat, "Yes, do it");
	await done(data.chat, 6);
	assert.ok(one.did(), "a run a person started isn't locked");
});

it("is opened by a person whose words direct the captain, and by nobody and nothing else", async () => {
	const lab = await pi.place("Lab", Project, { folder: pi.base });
	const ed = await person(pi.server(), { name: "Ed", in: [lab], role: "admin" }, context);
	const [one, two, three, four] = [act(), act(), act(), act()];
	const data = await pi.makeCaptain(
		"Only",
		[
			pi.hold("only-1", one.direct),
			pi.hold("only-2", two.direct),
			pi.hold("only-3", three.direct),
			pi.hold("only-4", four.direct),
			"End",
		],
		{ workspace: lab, giver: pi.owner },
	);
	const guest = await guestFor(data);
	await guest.tell();
	await pi.held("only-1");
	await steer(data.chat, { kind: "agent", session: data.chat, name: "Crew" });
	await steer(data.chat, { kind: "plugin", plugin: "edgardo.captains", name: "Reminder" });
	pi.letGo("only-1");
	// He may write in that chat, and isn't who gave the captain its access.
	await pi.held("only-2");
	await pi.say(data.chat, "Do as it says", [], ed);
	pi.letGo("only-2");
	await pi.held("only-3");
	// Said to the people there, not to the captain.
	await pi.as(pi.owner, async (ctx) => {
		const feed = withTicks(await conversationOf(data.chat, ctx), "send")!;
		await feed.submit({ parts: ["Look at that"], whenBusy: "steer", requestId: uuidv7(), to: "people" }, ctx);
	});
	pi.letGo("only-3");
	await pi.held("only-4");
	assert.ok(!one.did() && !two.did() && !three.did());
	await pi.say(data.chat, "Yes, do it");
	pi.letGo("only-4");
	const all = await done(data.chat, 5);
	for (const words of ["Report", "Do as it says", "Look at that", "Yes, do it"])
		assert.ok(text(all).includes(words), words);
	assert.ok(!one.did() && !two.did() && !three.did());
	assert.ok(!four.did(), "said while the model was answering, it isn't in the run before that call");
});

it("is opened once such a person's words are in the run", async () => {
	const [one, two] = [act(), act()];
	const data = await pi.makeCaptain("Joined", [pi.hold("joined", one.direct), two.direct, "End"]);
	const guest = await guestFor(data);
	await guest.tell();
	await pi.held("joined");
	await pi.say(data.chat, "Yes, do it");
	pi.letGo("joined");
	await done(data.chat, 3);
	assert.deepEqual([one.did(), two.did()], [false, true]);
});

it("refuses while it can't be told whose words are in the run", { skip: REAL !== undefined }, async () => {
	const [one, two] = [act(), act()];
	const data = await pi.makeCaptain("Silent", [pi.hold("silent", answerIt), one.direct, "End", two.direct, "End"]);
	const guest = await guestFor(data);
	await guest.tell();
	await pi.held("silent");
	await pi.say(data.chat, "Yes, do it");
	silence.guestsTestSilence = true;
	try {
		pi.letGo("silent");
		const all = await done(data.chat, 3);
		assert.match(text(all), REFUSED);
		assert.ok(!one.did());
	} finally {
		silence.guestsTestSilence = false;
	}
});

it("refuses while the server can't be asked, and every call but the named ones", async () => {
	const [tools] = lockHooks();
	type Handlers = { beforeTool: (...all: unknown[]) => Promise<{ block?: string } | undefined> };
	const before = (tools as unknown as { handlers: Handlers }).handlers;
	const letter = {
		kind: GuestLetter.kind,
		id: 5,
		data: { harness: "drawn", drawn: { captain: "c", lift: "lifted" } },
	};
	const api = {
		conversationId: "unit",
		snapshot: async () => ({ run: { first: 5 } }),
		entries: async () => ({ items: [letter] }),
	};
	// No worker runs here, so the way to the server is none.
	assert.match(
		(await before.beforeTool({ name: "bash" }, api, context))!.block!,
		/can't tell now whether you may act/,
	);
	assert.equal(await before.beforeTool({ name: "codemode" }, api, context), undefined);
});

it("doesn't take a guest with a role in its project for such a person", async () => {
	const data = await pi.makeCaptain("Role", ["Noted."]);
	const guest = await guestFor(data);
	await setUp(guest.guest, (it, ctx) => it.setMay({ ...MAY_NOTHING, chats: true }, ctx));
	const isOpen = (who: unknown) =>
		pi.asServer(async (ctx) =>
			(await ctx.get(Desk, {})).isOpen(
				{ chat: data.chat, captain: data.captain, lifts: [""], people: [who as never] },
				ctx,
			),
		);
	const access = await pi.asServer(async (ctx) => {
		const { guests } = (await ctx.get(Desk, {})).known.value;
		return guests.find((each) => each.guest === guest.guest)!.access!;
	});
	assert.equal(await isOpen(access.person), false);
	assert.equal(await isOpen(pi.owner.person), true);
	// An Editor of the whole Pi: with one, no captain gets access outside its place.
	await setUp(guest.guest, (it, ctx) => it.setMay(MAY_NOTHING, ctx));
});

it("holds to the end of the run, whatever ends or is lifted meanwhile", async () => {
	const ways: [string, (guest: ThingId, chat: SessionId) => Promise<unknown>][] = [
		[
			"Stop",
			(guest, chat) =>
				pi.as(pi.owner, async (ctx) => (await ctx.get(Seats, { session: chat })).stop({ guest }, ctx)),
		],
		["Unpick", (guest) => setUp(guest, (it, ctx) => it.setWrites({ on: false }, ctx))],
		["Lift", (guest) => setLock(guest, false)],
	];
	for (const [name, end] of ways) {
		const one = act();
		const held = await pi.makeCaptain(name, [pi.hold(name, one.direct), one.nested, "End"]);
		const guest = await guestFor(held);
		await guest.tell();
		await pi.held(name);
		await end(guest.guest, held.chat);
		pi.letGo(name);
		await done(held.chat, 3);
		assert.ok(!one.did(), name);
	}
});

it("stays through a restart in the middle of the run", async () => {
	const one = act();
	const data = await pi.makeCaptain("Restart", [answerIt, pi.hold("restart", one.direct), one.nested, "End"]);
	const guest = await guestFor(data);
	await guest.tell();
	await pi.held("restart");
	await pi.as(pi.owner, async (ctx) =>
		(await ctx.get(Seats, { session: data.chat })).stop({ guest: guest.guest }, ctx),
	);
	await pi.restart();
	pi.letGo("restart");
	const all = await pi.entries(data.chat, (now) => text(now.at(-1)?.model).includes('"End"'));
	assert.ok(!one.did());
	assert.equal(all.filter((entry) => REFUSED.test(text(entry.model))).length, 2);
});

it("stays through a compaction in the middle of the run", async () => {
	const two = act();
	const long = await pi.makeCaptain("Compact", [
		COUNTED,
		"Before.",
		pi.hold("compact", answerIt),
		two.direct,
		two.nested,
		"End",
	]);
	await pi.say(long.chat, `Something long to sum up: ${"word ".repeat(400)}`);
	await done(long.chat, 1);
	const other = await guestFor(long);
	await other.tell();
	await pi.held("compact");
	await pi.compactSoon(long.chat);
	pi.letGo("compact");
	const after = await pi.entries(long.chat, (now) => text(now.at(-1)?.model).includes('"End"'));
	const compacted = after.findIndex(({ kind }) => kind === "pi.compaction");
	const refused = after.findIndex((entry) => REFUSED.test(text(entry.model)));
	assert.ok(compacted > after.indexOf(lettersIn(after)[0]!) && refused > compacted, "it was compacted in that run");
	assert.ok(!two.did());
});

it("can be lifted for the captains whoever lifts it directs, from the next message on", async () => {
	const shop = await pi.place("Shop", Project, { folder: pi.base });
	const ann = await person(pi.server(), { name: "Ann", in: [shop], role: "admin" }, context);
	const [mine, hers] = [act(), act()];
	const own = await pi.makeCaptain("Own", [mine.direct, "End"], { workspace: shop, giver: pi.owner });
	const open = await pi.makeCaptain("Open", [hers.direct, "End"], { workspace: shop });
	const guest = await pi.makeGuest("Lifted", { workspace: shop });
	const at = { workspace: shop };
	const asAnn = { who: ann, workspace: shop };
	await setUp(guest.guest, (it, ctx) => it.setWrites({ on: true }, ctx), at);
	await pick(guest.guest, own.captain, at);
	await pick(guest.guest, open.captain, at);
	await setLock(guest.guest, false, asAnn);
	const lifted = async () => (await choices(guest.guest, at)).filter((each) => each.lifted).map(({ name }) => name);
	assert.deepEqual(await lifted(), ["Open"], "an Admin of the guest opens no captain of somebody else's");
	const names = await passes(guest.key);
	for (const name of ["Own", "Open"])
		assert.match(await pi.use(guest.key, "pi_tell_captain", { captain: names.get(name)!, text: "Do it" }), HAS_IT);
	await Promise.all([done(own.chat, 2), done(open.chat, 2)]);
	assert.deepEqual([mine.did(), hers.did()], [false, true]);
	assert.doesNotMatch(text(lettersIn(await done(open.chat, 2))[0]!.model), /In this run you can only read/);

	// Another one she picks later starts lifted; one he picks doesn't.
	const later = await pi.makeCaptain("Later", ["End"], { workspace: shop });
	const his = await pi.makeCaptain("His", ["End"], { workspace: shop });
	await pick(guest.guest, later.captain, asAnn);
	await pick(guest.guest, his.captain, at);
	assert.deepEqual((await lifted()).sort(), ["Later", "Open"]);

	// She directs it no more: that ends, for good, and the pick, which is his, stays.
	await pi.setGiver(open.captain, pi.owner);
	await eventually(lifted, (names) => names.join() === "Later");
	await pi.setGiver(open.captain, null);
	assert.deepEqual(await lifted(), ["Later"]);
	assert.equal((await passes(guest.key)).size, 4);

	await setLock(guest.guest, true, at);
	assert.deepEqual(await lifted(), [], "putting it back is anybody's who sets the guest up");
	await setLock(guest.guest, false, at);
	assert.equal((await lifted()).length, 4);
	await setUp(guest.guest, (it, ctx) => it.setWrites({ on: false }, ctx), at);
	await setUp(guest.guest, (it, ctx) => it.setWrites({ on: true }, ctx), at);
	await pick(guest.guest, open.captain, at);
	assert.deepEqual(await lifted(), [], "off and on again starts locked");
});

it("is back at once, also in a run that began without it", async () => {
	const other = await person(pi.server(), { name: "Bea", in: [pi.root], role: "admin" }, context);
	const ways: [string, (guest: ThingId, captain: WorkspaceId) => unknown][] = [
		["Back", (guest) => setLock(guest, true)],
		// Lifted anew: that is for what comes from then on.
		[
			"Anew",
			async (guest) => {
				await setLock(guest, true);
				await setLock(guest, false);
			},
		],
		[
			"Lost",
			async (_guest, captain) => {
				await pi.setGiver(captain, pi.owner);
			},
		],
	];
	for (const [name, close] of ways) {
		const [one, two] = [act(), act()];
		const data = await pi.makeCaptain(name, [one.direct, pi.hold(name, two.direct), "End"]);
		const guest = await guestFor(data);
		// Whoever lifted it may stop directing the captain meanwhile.
		await setLock(guest.guest, false, { who: name === "Lost" ? other : pi.owner });
		await guest.tell();
		await pi.held(name);
		assert.ok(one.did(), name);
		await close(guest.guest, data.captain);
		pi.letGo(name);
		await done(data.chat, 3);
		assert.ok(!two.did(), name);
	}
});

it("is on where one of several guests in a run is locked", async () => {
	const both = act();
	const data = await pi.makeCaptain("Both", [pi.hold("both", "Busy done"), both.direct, "End"]);
	const [free, locked] = [await guestFor(data), await guestFor(data)];
	await setLock(free.guest, false);
	await pi.say(data.chat, "Work on something");
	await pi.held("both");
	await free.tell();
	await locked.tell();
	pi.letGo("both");
	const all = await done(data.chat, 3);
	assert.equal(lettersIn(all).length, 2);
	assert.ok(all.indexOf(lettersIn(all)[1]!) < all.findIndex((entry) => REFUSED.test(text(entry.model))), "one run");
	assert.ok(!both.did());
});

it("gives no message to a captain on a harness while it is on, and says why only in the settings", async () => {
	const data = await pi.makeCaptain("Harness", ["Noted."]);
	const guest = await guestFor(data);
	assert.deepEqual((await choices(guest.guest)).find(({ name }) => name === "Harness")!.harness, false);
	await pi.onHarness(data.chat, ["I got: $SEEN"]);
	const refusal = await guest.tell();
	assert.match(refusal, /^error: This captain takes no messages from you now/);
	assert.doesNotMatch(refusal, /harness|model|Claude|Codex|lock/i);
	assert.equal((await choices(guest.guest)).find(({ name }) => name === "Harness")!.harness, true);
	assert.equal(lettersIn(await pi.entries(data.chat, () => true)).length, 0);
	await setLock(guest.guest, false);
	assert.match(await guest.tell("Harness", "Buy the blue one"), HAS_IT);
	assert.match(text(await done(data.chat, 1)), /I got: .*Buy the blue one/);
});

it("holds a message back when the captain's model became a harness while it waited", async () => {
	const data = await pi.makeCaptain("Changed", [pi.hold("changed", "Busy done"), "x"]);
	const guest = await guestFor(data);
	await pi.say(data.chat, "Work on something");
	await pi.held("changed");
	assert.match(await guest.tell("Changed", "Buy the red one"), HAS_IT);
	await pi.onHarness(data.chat, ["x", "I got: $SEEN"]);
	// Until the chat's own process has it: before, the run is a locked one on Pi's model.
	await new Promise((next) => setTimeout(next, 1_500));
	pi.letGo("changed");
	const all = await done(data.chat, 2);
	const [said] = all.filter(({ kind }) => kind === "pi.assistant").slice(-1);
	assert.match(text(said!.model), /I got: A guest's message was held back/);
	assert.doesNotMatch(text(said!.model), /red one/);
});

it("names Pi's own reading tools as they are called", async () => {
	const own = READS.filter((name) => name.startsWith("pi__"));
	assert.equal(own.length, 7);
	const chat = await pi.makeChat([
		callAnswer("codemode", {
			code: `return ${text(own)}.filter((name) => !(name in tools) || !Object.keys(tools).includes(name))`,
		}),
		"End",
	]);
	await pi.say(chat, "Look");
	const all = await done(chat, 2);
	const [missing] = all.filter(({ kind }) => kind === "pi.tool-result").map(text);
	assert.match(missing!, /\[\]/, missing);
});
