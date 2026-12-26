// What a run's transcript says of it, where it isn't plain: other people's messages in between, questions, failures.
import assert from "node:assert/strict";
import { it } from "node:test";
import { endsAsking, type Said, seenIn, unrestIn } from "../run-reader.ts";

const rest = { running: false, reason: "", detail: "" };
const busy = { ...rest, running: true };
const answer = (text: string): Said => ({ kind: "answer", text, model: "m", asks: endsAsking(text), at: 5 });
const step: Said = { kind: "step", model: "m", at: 3 };
const input: Said = { kind: "input", at: 6 };
const state = (...args: Parameters<typeof seenIn>) => {
	const { state, answer } = seenIn(...args);
	return [state, answer];
};

it("waits for its turn, its work and its question", () => {
	assert.deepEqual(state(busy, undefined, []), ["queued", ""]);
	assert.deepEqual(state(rest, undefined, []), ["absent", ""]);
	assert.deepEqual(state(rest, [], []), ["quiet", ""]);
	assert.deepEqual(state(busy, [step], []), ["working", ""]);
	assert.deepEqual(state(busy, [step], [1]), ["waiting", ""]);
	assert.deepEqual(state(rest, [step, answer("I asked.")], [1]), ["waiting", "I asked."]);
	assert.deepEqual(state(rest, [answer("I asked."), answer("Sent.")], []), ["answered", "Sent."]);
});

it("ends with its own answer once somebody else's message follows", () => {
	assert.deepEqual(state(busy, [answer("Mine."), input, step], []), ["answered", "Mine."]);
	assert.deepEqual(state(busy, [answer("Mine."), input, answer("Theirs.")], [9]), ["answered", "Mine."]);
	// Steered before it answered: the answer that follows is the run's.
	assert.deepEqual(state(rest, [step, input, answer("Both.")], []), ["answered", "Both."]);
});

it("tells a failure from a stop", () => {
	const failed = { ...rest, reason: "model_error", detail: "overloaded" };
	assert.equal(seenIn(failed, [step], []).state, "failed");
	assert.equal(seenIn(failed, [step], []).detail, "overloaded");
	assert.deepEqual(state({ ...rest, reason: "aborted" }, [step], []), ["stopped", ""]);
});

it("counts a session at rest only after the run's own finished answer", () => {
	const quiet = { running: false, scheduled: false, asks: false, terminal: false };
	const done = [step, answer("All sent.")];
	assert.equal(unrestIn(done, quiet), "");
	assert.equal(unrestIn(done, { ...quiet, running: true }), "busy");
	assert.equal(unrestIn(done, { ...quiet, scheduled: true }), "scheduled");
	assert.equal(unrestIn(done, { ...quiet, asks: true }), "asks");
	assert.equal(unrestIn(done, { ...quiet, terminal: true }), "terminal");
	assert.equal(unrestIn([answer("Shall I send it?")], quiet), "asks");
	assert.equal(unrestIn([...done, input], quiet), "written");
	// Also when that was answered, or written while the run went on.
	assert.equal(unrestIn([...done, input, answer("Yes.")], quiet), "written");
	assert.equal(unrestIn([input, ...done], quiet), "written");
	assert.equal(unrestIn([...done, step], quiet), "written");
	assert.equal(unrestIn([], quiet), "written");
	assert.equal(unrestIn(undefined, quiet), "written");
});

it("takes an answer that ends by asking for a question, not one that asked on the way", () => {
	for (const text of [
		"Ready. Shall I send it?",
		"Shall I send it? **(yes/no)**",
		"Which one?\n\n- the first\n- the second",
		"Shall I send it?\n\nThe draft is in `notes.md`.",
		"¿La envío?",
		"送りますか？",
	])
		assert.equal(endsAsking(text), true, text);
	for (const text of [
		"All sent.",
		"See https://example.com/?a=1 for it.",
		"Run `ls ?` to see them.",
		"Done.\n\n```\nwhat?\n```",
		"What failed? The build.\n\nI fixed it.\n\nAll tests pass.",
	])
		assert.equal(endsAsking(text), false, text);
});

it("keeps waiting for the answer to its own question while somebody chats in its session", () => {
	const at = (said: Said, time: number) => ({ ...said, at: time });
	const said = [at(answer("I asked."), 10), at(input, 20), at(answer("Hello."), 30)];
	assert.equal(seenIn(rest, said, [5]).state, "waiting");
	assert.equal(seenIn(busy, said.slice(0, 2), [5]).state, "waiting");
	assert.equal(seenIn(rest, said, []).state, "answered");
	// Asked for what that person wrote: not the run's question.
	assert.equal(seenIn(rest, said, [25]).state, "answered");
	// Steered before it answered, the question is still the run's.
	assert.equal(seenIn(rest, [at(input, 5), at(answer("I asked."), 10)], [7]).state, "waiting");
});
