import assert from "node:assert/strict";
import { it } from "node:test";
import { beyond, endsAsking, type Facts, isFixed, isStill, REASONS, reasonsIn } from "../reasons.ts";
import { SNOOZED, snoozeIn, TERMS } from "../snoozes.ts";
import { isSince } from "../timers.ts";

const DONE: Facts = { attention: "none", run: "idle", busy: 0, answeredAt: 5, readAt: 5, pinned: false, kept: false };

it("finds nothing in a session that answered and was read, or in which nothing was said", () => {
	assert.deepEqual(reasonsIn(DONE), []);
	assert.deepEqual(reasonsIn({ ...DONE, run: undefined, busy: undefined, answeredAt: 0, readAt: undefined }), []);
	assert.deepEqual(reasonsIn({ ...DONE, run: "stopped" }), []);
});

it("says each reason a row shows", () => {
	const cases: [Partial<Facts>, string][] = [
		[{ attention: "working" }, "working"],
		[{ run: "busy" }, "working"],
		[{ busy: 1 }, "working"],
		[{ attention: "needs-you" }, "asks"],
		[{ attention: "failed" }, "failed"],
		[{ run: "failed" }, "failed"],
		[{ answeredAt: 6 }, "unseen"],
		[{ readAt: undefined }, "unseen"],
		[{ pinned: true }, "pinned"],
		[{ kept: true }, "kept"],
	];
	for (const [facts, reason] of cases) assert.deepEqual(reasonsIn({ ...DONE, ...facts }), [reason]);
});

it("lets a tick cover only what it was put on, and never what would stop work", () => {
	assert.deepEqual(beyond(["unseen"], ["unseen"]), []);
	assert.deepEqual(beyond(["unseen", "open"], ["unseen"]), ["open"]);
	const fixed = REASONS.filter((reason) => isFixed([reason]));
	assert.deepEqual(fixed, ["working", "crew", "denied", "kept"]);
	assert.deepEqual(beyond(fixed, fixed), fixed);
});

it("counts the days from the last activity, or from when it came back", () => {
	const day = 24 * 60 * 60_000;
	assert.equal(isStill(0, 0, 7, 7 * day), true);
	assert.equal(isStill(1, 0, 7, 7 * day), false);
	assert.equal(isStill(0, 1, 7, 7 * day), false);
});

it("sees a question at the end of an answer, not in code or an address", () => {
	assert.equal(endsAsking("Done.\n\nShall I send it?"), true);
	assert.equal(endsAsking("Which one?\n\n- A\n- B"), true);
	assert.equal(endsAsking("See https://example.com/?a=1 and `a ? b : c`."), false);
	assert.equal(endsAsking("Why? Because.\n\nIt is fixed.\n\nAll tests pass."), false);
});

it("knows which versions of Automations say what they wake", () => {
	for (const version of ["0.1.3", "0.1.4", "0.2.0", "1.0.0"]) assert.equal(isSince(version), true, version);
	for (const version of ["0.1.2", "0.0.9", "", "x"]) assert.equal(isSince(version), false, version);
});

it("knows which versions of the Machines sidebar snooze, and reads their marks", () => {
	assert.deepEqual(
		["0.6.0", "0.6.9", "0.7.0", "0.7.1", "1.0.0", ""].map((version) => isSince(version, [0, 7, 0])),
		[false, false, true, true, true, false],
	);
	const read = (terms: unknown, on: unknown = true) => snoozeIn({ [SNOOZED]: on, [TERMS]: terms });
	assert.deepEqual(read('{"kind":"until","at":1,"until":5,"answered":0}'), { kind: "snoozed", until: 5 });
	assert.deepEqual(read('{"kind":"until","at":1,"until":0,"answered":0}'), { kind: "snoozed", until: 0 });
	assert.deepEqual(read('{"kind":"back","why":"time"}'), { kind: "back" });
	for (const odd of [undefined, "", "no JSON", "null", "7", '{"kind":"later"}', '{"kind":"until","until":"x"}'])
		assert.deepEqual(read(odd), { kind: "snoozed" }, String(odd));
	assert.equal(snoozeIn({}), undefined);
	assert.equal(read('{"kind":"until","until":5}', false), undefined);
});
