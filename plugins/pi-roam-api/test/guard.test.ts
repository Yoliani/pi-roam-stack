// The counts that keep the API small under load, without a Pi.

import assert from "node:assert/strict";
import { it } from "node:test";
import { ALL_WAITS_MAX, guard, WAITS_MAX } from "../guard.ts";
import { Meter, NAMES_MAX } from "../meter.ts";
import type { KeyRow } from "../own.ts";

it("counts each name by itself, and starts over each minute", () => {
	let now = 0;
	const meter = new Meter(2, () => now);
	assert.deepEqual([meter.take("a"), meter.take("a"), meter.take("a"), meter.take("b")], [true, true, false, true]);
	now = 60_000;
	assert.equal(meter.take("a"), true);
});

it("keeps no more names than its most: later ones share a count, known ones keep theirs", () => {
	let now = 0;
	const meter = new Meter(2, () => now);
	for (let index = 0; index < NAMES_MAX; index++) assert.equal(meter.take(`address ${index}`), true);
	assert.deepEqual([meter.take("x"), meter.take("y"), meter.take("z")], [true, true, false]);
	assert.equal(meter.take("address 0"), true);
	now = 60_000;
	assert.equal(meter.take("z"), true);
});

it("bounds the waits of all keys together, and gives a place back", async () => {
	// Cast: waiting asks the store nothing.
	const { waiting } = guard({} as Parameters<typeof guard>[0]);
	const key = (id: number) => ({ id: String(id) }) as KeyRow;
	const { promise, resolve } = Promise.withResolvers<void>();
	const under = Array.from({ length: ALL_WAITS_MAX }, (_, at) =>
		waiting(key(Math.floor(at / WAITS_MAX)), () => promise),
	);
	await assert.rejects(
		waiting(key(99), async () => {}),
		{ code: "too_many" },
	);
	resolve();
	await Promise.all(under);
	await waiting(key(99), async () => {});
});
