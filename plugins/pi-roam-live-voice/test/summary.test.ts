// The summary beside a call: what a call starts with, and that nothing about a summary can hold it up or end it.
import assert from "node:assert/strict";
import { it } from "node:test";
import { latestMessages } from "../conversation.ts";
import type { VoiceSession } from "../provider.ts";
import { summaryFeed } from "../summary.ts";

const tick = () => new Promise((next) => setTimeout(next, 5));
function feed(limitMs?: number) {
	const call = new AbortController();
	const notices: string[] = [];
	const given: string[] = [];
	const asked: { signal: AbortSignal; answer: PromiseWithResolvers<string> }[] = [];
	const summaries = summaryFeed({
		signal: call.signal,
		notice: (message) => notices.push(message),
		summarize: (signal) => {
			const answer = Promise.withResolvers<string>();
			asked.push({ signal, answer });
			return answer.promise;
		},
		...(limitMs === undefined ? {} : { limitMs }),
	});
	const voice = { audio() {}, close() {}, summary: (text) => given.push(text) } satisfies VoiceSession;
	return { call, notices, given, asked, summaries, voice };
}

it("starts with the newest messages that fit, and knows when they are all", () => {
	assert.deepEqual(latestMessages([]), { text: "", whole: true });
	assert.deepEqual(latestMessages(["Person: a", "Agent: b"]), { text: "Person: a\nAgent: b", whole: true });
	const many = Array.from({ length: 50 }, (_, at) => `${at}: ${"x".repeat(200)}`);
	const latest = latestMessages(many);
	assert.equal(latest.whole, false);
	assert.ok(latest.text.length < 4100 && latest.text.startsWith("31: ") && latest.text.includes("49: "));
	const long = latestMessages(["y".repeat(5000)]);
	assert.deepEqual([long.whole, long.text.length], [false, 1001]);
});

it("gives a summary when the voice is there, whichever comes first", async () => {
	const early = feed();
	void early.summaries.make("Before:");
	early.asked[0]?.answer.resolve("A");
	await tick();
	assert.deepEqual(early.given, []);
	early.summaries.join(early.voice);
	assert.deepEqual(early.given, ["Before:\nA"]);

	const late = feed();
	void late.summaries.make("Before:");
	late.summaries.join(late.voice);
	assert.deepEqual(late.given, []);
	late.asked[0]?.answer.resolve("B");
	await tick();
	assert.deepEqual([late.given, late.notices], [["Before:\nB"], []]);
});

it("gives up on a slow summary with a notice, and stops its request", async () => {
	const { asked, given, notices, summaries, voice } = feed(20);
	summaries.join(voice);
	await summaries.make("Before:");
	assert.equal(asked[0]?.signal.aborted, true);
	assert.match(notices.join(), /took too long.*goes on without it/);
	asked[0]?.answer.resolve("Too late");
	await tick();
	assert.deepEqual(given, []);
});

it("lets only the newest summary through, and says nothing once the call ended", async () => {
	const { call, asked, given, notices, summaries, voice } = feed();
	summaries.join(voice);
	void summaries.make("Before:");
	void summaries.make("Updated:");
	asked[1]?.answer.resolve("new");
	asked[0]?.answer.resolve("old");
	await tick();
	assert.deepEqual(given, ["Updated:\nnew"]);
	const last = summaries.make("Updated:");
	call.abort();
	await last;
	assert.equal(asked[2]?.signal.aborted, true);
	assert.deepEqual([given.length, notices], [1, []]);
});
