// What a run's transcript says of it, where it isn't plain: other people's messages in between, questions, failures.
import assert from "node:assert/strict";
import { it } from "node:test";
import { type Said, seenIn } from "../run-reader.ts";

const rest = { running: false, reason: "", detail: "" };
const busy = { ...rest, running: true };
const answer = (text: string): Said => ({ kind: "answer", text, model: "m" });
const step: Said = { kind: "step", model: "m" };
const input: Said = { kind: "input" };
const state = (...args: Parameters<typeof seenIn>) => {
	const { state, answer } = seenIn(...args);
	return [state, answer];
};

it("waits for its turn, its work and its question", () => {
	assert.deepEqual(state(busy, undefined, false), ["queued", ""]);
	assert.deepEqual(state(rest, undefined, false), ["absent", ""]);
	assert.deepEqual(state(rest, [], false), ["quiet", ""]);
	assert.deepEqual(state(busy, [step], false), ["working", ""]);
	assert.deepEqual(state(busy, [step], true), ["waiting", ""]);
	assert.deepEqual(state(rest, [step, answer("I asked.")], true), ["waiting", "I asked."]);
	assert.deepEqual(state(rest, [answer("I asked."), answer("Sent.")], false), ["answered", "Sent."]);
});

it("ends with its own answer once somebody else's message follows", () => {
	assert.deepEqual(state(busy, [answer("Mine."), input, step], false), ["answered", "Mine."]);
	assert.deepEqual(state(busy, [answer("Mine."), input, answer("Theirs.")], true), ["answered", "Mine."]);
	// Steered before it answered: the answer that follows is the run's.
	assert.deepEqual(state(rest, [step, input, answer("Both.")], false), ["answered", "Both."]);
});

it("tells a failure from a stop", () => {
	const failed = { ...rest, reason: "model_error", detail: "overloaded" };
	assert.equal(seenIn(failed, [step], false).state, "failed");
	assert.equal(seenIn(failed, [step], false).detail, "overloaded");
	assert.deepEqual(state({ ...rest, reason: "aborted" }, [step], false), ["stopped", ""]);
});
