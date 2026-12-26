// What became of a message, from entries and live state alone: the cases a real run makes hard to reach on purpose.

import assert from "node:assert/strict";
import { it } from "node:test";
import { AssistantEntry } from "@earendil-works/pi-roam/v1";
import { INPUT_ENTRY } from "@earendil-works/pi-roam/v1/harness";
import type { EntryRecord, LiveState } from "@earendil-works/pi-roam/v1/web";
import { outcomeOf } from "../outcome.ts";

// Casts: only what `outcomeOf` reads of an entry is here.
const answer = (stopReason: string, text = "") =>
	({
		kind: AssistantEntry.kind,
		model: [{ role: "assistant", content: text === "" ? [] : [{ type: "text", text }], stopReason, timestamp: 5 }],
	}) as unknown as EntryRecord;
const input = {
	kind: INPUT_ENTRY,
	data: { author: { kind: "person", person: "p", name: "Ann" } },
} as unknown as EntryRecord;
const running = { run: {} } as LiveState;
const failed = (reason: string) => ({ runFailure: { reason } }) as LiveState;

const answered = (text: string) => ({ state: "answered", answer: text, at: 5 });

it("takes the first final words after the message, not what is said on the way", () => {
	const entries = [answer("toolUse", "Let me look."), answer("stop", "Four."), input, answer("stop", "Five.")];
	assert.deepEqual(outcomeOf(entries, undefined), answered("Four."));
	assert.deepEqual(outcomeOf(entries.slice(0, 1), running), { state: "working" });
});

it("counts the answer to a message that joined the run as this one's too", () => {
	assert.deepEqual(outcomeOf([answer("toolUse"), input, answer("stop", "Both.")], undefined), answered("Both."));
});

it("doesn't take another message's answer for one whose run broke", () => {
	const later = [input, answer("stop", "Not yours.")];
	assert.deepEqual(outcomeOf([answer("aborted"), ...later], undefined), { state: "stopped" });
	assert.deepEqual(outcomeOf([answer("error"), ...later], undefined), { state: "failed", reason: "model_error" });
	assert.deepEqual(outcomeOf([answer("stop"), ...later], undefined), { state: "ended" });
});

it("goes on through an error the run tries again", () => {
	assert.deepEqual(outcomeOf([answer("error")], running), { state: "working" });
	assert.deepEqual(outcomeOf([answer("error"), answer("stop", "Now.")], undefined), answered("Now."));
});

it("says why a run ended without words", () => {
	assert.deepEqual(outcomeOf([], failed("no_model")), { state: "failed", reason: "no_model" });
	assert.deepEqual(outcomeOf([answer("aborted")], failed("aborted")), { state: "stopped" });
	assert.deepEqual(outcomeOf([], undefined), { state: "ended" });
});
