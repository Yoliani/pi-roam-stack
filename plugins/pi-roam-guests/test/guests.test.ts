// A guest in a real chat: what goes out to it, what it may do with its key, and what comes of its answer. On a whole
// throwaway Pi, as each case runs through the page's own calls, a chat's worker, the server and the door.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { withTicks } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { Seats } from "../contract.ts";
import { answersIn, eventually, HOOK, HOOK_KEY, passIn, postsIn, type TestPi, testPi, textOf } from "./pi.ts";

let pi: TestPi;
before(async () => {
	pi = await testPi();
});
after(() => pi.close());

it("gets the message that calls it and the exchange before, and answers there under its name", async () => {
	const grace = await pi.makeGuest("Grace");
	const chat = await pi.makeChat(["First answer.", "Second answer.", "That is for Grace.", "Noted."]);
	await pi.say(chat, "The first question");
	await pi.entries(chat, (all) => answersIn(all) === 1);
	await pi.say(chat, "The second question");
	await pi.entries(chat, (all) => answersIn(all) === 2);
	await pi.say(chat, "is this plan sound?", [grace]);
	const call = await pi.bot.call(1);
	assert.equal(call.headers.authorization, `Bearer ${HOOK_KEY}`);
	assert.match(call.context, /The second question\n.*Second answer\.\n\n.*\n.*@Grace is this plan sound\?/);
	assert.doesNotMatch(call.context, /first/i);
	await pi.seats(chat, ([seat]) => seat?.state === "working");
	await pi.entries(chat, (all) => answersIn(all) === 3);

	const args = { call: passIn(call.context), text: "Mostly. See **step 2**." };
	assert.equal(await pi.use(grace.key, "pi_answer", args), "Your answer is in the chat");
	assert.equal(await pi.use(grace.key, "pi_answer", args), "Your answer is in the chat");
	const all = await pi.entries(chat, (now) => postsIn(now).length > 0);
	assert.equal(postsIn(all).length, 1, "sent twice, there once");
	assert.deepEqual((postsIn(all)[0]!.data as { drawn: unknown }).drawn, { guest: grace.guest, text: args.text });
	assert.match(textOf(postsIn(all)[0]), /another party, not from your user.*<guest_said>\\nMostly/);
	await pi.seats(chat, ([seat]) => seat?.state === "answered");
	assert.equal(answersIn(all), 3, "the chat's agent got no turn for it");
	await pi.say(chat, "Thanks");
	await pi.entries(chat, (now) => answersIn(now) === 4);
	assert.equal(pi.bot.calls.length, 1, "it doesn't read along");
});

it("may only answer, and only where it was called", async () => {
	const ada = await pi.makeGuest("Ada");
	const bob = await pi.makeGuest("Bob");
	const chat = await pi.makeChat(["Ada has it."]);
	const n = pi.bot.calls.length;
	await pi.say(chat, "what do you think?", [ada]);
	const call = passIn((await pi.bot.call(n + 1)).context);
	const { body } = await pi.ask(ada.key, "tools/list");
	assert.deepEqual(
		body.result.tools.map(({ name }: { name: string }) => name),
		["pi_answer"],
	);
	for (const tool of ["pi_chats", "pi_read", "pi_write", "pi_start", "pi_questions", "pi_reply"])
		assert.equal(await pi.use(ada.key, tool, { chat, text: "x" }), "error: Unknown tool");
	assert.match(await pi.use(ada.key, "pi_answer", { call: chat, text: "x" }), /^error: This call is over/);
	assert.match(await pi.use(bob.key, "pi_answer", { call, text: "x" }), /^error: This call is over/);
	assert.equal(await pi.use(ada.key, "pi_answer", { call, text: "Fine." }), "Your answer is in the chat");

	await pi.sendAway(chat, ada.guest);
	assert.match(await pi.use(ada.key, "pi_answer", { call, text: "And another thing" }), /^error: This call is over/);
	await pi.seats(chat, (seats) => seats.length === 0);
	await pi.say(chat, "once more", [ada]);
	const again = passIn((await pi.bot.call(n + 2)).context);
	assert.notEqual(again, call);
	assert.match(await pi.use(ada.key, "pi_answer", { call, text: "Old" }), /^error: This call is over/);
});

it("says why it can't be reached, and calls again when asked", async () => {
	const carl = await pi.makeGuest("Carl", { connected: false });
	const chat = await pi.makeChat(["Carl has it."]);
	await pi.say(chat, "hello", [carl]);
	const [none] = await pi.seats(chat, ([seat]) => seat?.state === "failed");
	assert.equal(none!.why, "noHook");
	const n = pi.bot.calls.length;
	await pi.guest(carl.guest, (it, ctx) => withTicks(it, "configure")!.setHook({ url: HOOK, key: HOOK_KEY }, ctx));
	const again = () =>
		pi.as(pi.owner, async (ctx) => (await ctx.get(Seats, { session: chat })).again({ guest: carl.guest }, ctx));
	for (const [status, why] of [
		[401, "key"],
		[404, "gone"],
		[429, "busy"],
		[302, "status"],
	] as const) {
		pi.bot.status = status;
		await again();
		await pi.seats(chat, ([seat]) => seat?.state === "failed" && seat.why === why);
	}
	pi.bot.status = 200;
	await again();
	await pi.seats(chat, ([seat]) => seat?.state === "working");
	assert.equal(pi.bot.calls.length, n + 5, "a redirect isn't followed");
	assert.match(pi.bot.calls.at(-1)!.context, /@Carl hello/);
});

it("is cut off by a new key at once, and by its removal", async () => {
	const dora = await pi.makeGuest("Dora");
	assert.equal((await pi.ask(dora.key, "ping")).status, 200);
	const { key } = await pi.guest(dora.guest, (it, ctx) => withTicks(it, "configure")!.newKey({}, ctx));
	assert.equal((await pi.ask(dora.key, "ping")).status, 401);
	assert.equal((await pi.ask(key, "ping")).status, 200);
	await pi.asServer(async (ctx) => (await ctx.get(Things, {})).remove({ thing: dora.guest }, ctx));
	await eventually(
		async () => (await pi.ask(key, "ping")).status,
		(status) => status === 401,
	);
});
