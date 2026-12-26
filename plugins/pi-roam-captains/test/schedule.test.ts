// When a reminder on a clock comes, over days, weeks and changes of the clocks.
import assert from "node:assert/strict";
import { it } from "node:test";
import { nextTime, type Schedule, whenOf } from "../schedule.ts";

const at = (iso: string) => Date.parse(iso);
const iso = (ms: number) => new Date(ms).toISOString();
const WEEKDAYS: Schedule["days"] = ["mon", "tue", "wed", "thu", "fri"];

/** The next `count` times of `schedule` after `from`, as UTC. */
function times(schedule: Schedule, from: string, count: number): string[] {
	const found: number[] = [];
	for (let after = at(from); found.length < count; ) {
		after = nextTime(schedule, after);
		found.push(after);
	}
	return found.map(iso);
}

it("comes at its time on its weekdays, over a weekend", () => {
	// 2 January 2026 is a Friday.
	assert.deepEqual(times({ time: "09:00", days: WEEKDAYS, timezone: "UTC" }, "2026-01-01T09:00:00Z", 3), [
		"2026-01-02T09:00:00.000Z",
		"2026-01-05T09:00:00.000Z",
		"2026-01-06T09:00:00.000Z",
	]);
	assert.deepEqual(times({ time: "09:00", days: ["fri"], timezone: "UTC" }, "2026-01-02T09:00:00Z", 1), [
		"2026-01-09T09:00:00.000Z",
	]);
});

it("takes the weekday where the person is, not in UTC", () => {
	// Monday 08:00 in Tokyo is still Sunday in UTC.
	assert.deepEqual(times({ time: "08:00", days: ["mon"], timezone: "Asia/Tokyo" }, "2026-01-03T00:00:00Z", 1), [
		"2026-01-04T23:00:00.000Z",
	]);
});

it("keeps its local hour when the clocks change, both ways", () => {
	const madrid = { time: "09:00", days: ["sat", "sun", "mon"], timezone: "Europe/Madrid" } as const;
	const schedule: Schedule = { ...madrid, days: [...madrid.days] };
	assert.deepEqual(times(schedule, "2026-03-28T00:00:00Z", 3), [
		"2026-03-28T08:00:00.000Z",
		"2026-03-29T07:00:00.000Z",
		"2026-03-30T07:00:00.000Z",
	]);
	assert.deepEqual(times(schedule, "2026-10-24T00:00:00Z", 3), [
		"2026-10-24T07:00:00.000Z",
		"2026-10-25T08:00:00.000Z",
		"2026-10-26T08:00:00.000Z",
	]);
});

it("comes once on a day whose clocks skip or repeat its time", () => {
	const all: Schedule = {
		time: "02:30",
		days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
		timezone: "Europe/Madrid",
	};
	// Skipped: 02:30 doesn't exist on 29 March, so it comes at 03:30.
	assert.deepEqual(times(all, "2026-03-28T12:00:00Z", 2), ["2026-03-29T01:30:00.000Z", "2026-03-30T00:30:00.000Z"]);
	// Repeated: the first of the two on 25 October.
	assert.deepEqual(times(all, "2026-10-24T12:00:00Z", 2), ["2026-10-25T00:30:00.000Z", "2026-10-26T01:30:00.000Z"]);
});

it("reads minutes or a time, and refuses a mix", () => {
	const now = at("2026-01-01T10:00:00Z");
	assert.deepEqual(whenOf({ minutes: 5 }, now), { at: now + 300_000, every: null, schedule: null });
	assert.deepEqual(whenOf({ minutes: 5, repeat: 60 }, now), { at: now + 300_000, every: 3_600_000, schedule: null });
	const once = whenOf({ time: "09:00", timezone: "UTC" }, now);
	assert.equal(iso(once.at), "2026-01-02T09:00:00.000Z");
	assert.deepEqual(once.schedule, { time: "09:00", days: null, timezone: "UTC" });
	assert.equal(whenOf({ time: "09:00" }, now).schedule?.timezone, Intl.DateTimeFormat().resolvedOptions().timeZone);
	assert.throws(() => whenOf({}, now), /either `minutes`/);
	assert.throws(() => whenOf({ minutes: 5, time: "09:00" }, now), /either `minutes`/);
	assert.throws(() => whenOf({ minutes: 5, days: ["mon"] }, now), /go with `time`/);
	assert.throws(() => whenOf({ time: "09:00", repeat: 60 }, now), /goes with `minutes`/);
	assert.throws(() => whenOf({ time: "09:00", timezone: "Mars/Base" }, now), /no time zone/);
});
