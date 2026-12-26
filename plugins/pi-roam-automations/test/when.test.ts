// When an automation runs: the clock in its time zone, also on the days the clocks change, and what was missed as one.
import assert from "node:assert/strict";
import { it } from "node:test";
import { checkWhen, firstTime, nextTime, nextTimes, type When } from "../when.ts";

const at = (iso: string) => Date.parse(iso);
const iso = (time: number) => new Date(time).toISOString();
const clock = (time: string, zone: string, ...days: string[]) =>
	({ kind: "clock", time, zone, days: days.length === 0 ? ALL : days }) as Extract<When, { kind: "clock" }>;
const ALL = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const WEEKDAYS = ALL.slice(0, 5);
const times = (when: When, now: string, count: number) => nextTimes(when, at(now), count).map(iso);

it("keeps a clock's hour when the clocks go forward and back", () => {
	const nine = clock("09:00", "Europe/Madrid");
	// Forward on 28 March 2027, back on 31 October.
	assert.deepEqual(times(nine, "2027-03-27T00:00:00Z", 3), [
		"2027-03-27T08:00:00.000Z",
		"2027-03-28T07:00:00.000Z",
		"2027-03-29T07:00:00.000Z",
	]);
	assert.deepEqual(times(nine, "2027-10-30T00:00:00Z", 3), [
		"2027-10-30T07:00:00.000Z",
		"2027-10-31T08:00:00.000Z",
		"2027-11-01T08:00:00.000Z",
	]);
});

it("runs once on a day whose hour the clocks skip, as much later, and once on a day that has it twice", () => {
	const halfPastTwo = clock("02:30", "Europe/Madrid");
	assert.deepEqual(times(halfPastTwo, "2027-03-27T12:00:00Z", 2), [
		// 02:30 isn't there: 03:30.
		"2027-03-28T01:30:00.000Z",
		"2027-03-29T00:30:00.000Z",
	]);
	assert.deepEqual(times(halfPastTwo, "2027-10-30T12:00:00Z", 2), [
		// The first of the two.
		"2027-10-31T00:30:00.000Z",
		"2027-11-01T01:30:00.000Z",
	]);
	// Between the two: that day is done.
	assert.equal(iso(nextTime(halfPastTwo, 1, at("2027-10-31T00:45:00Z"))), "2027-11-01T01:30:00.000Z");
	// Midnight itself is skipped in Santiago on 5 September 2027.
	assert.equal(
		iso(firstTime(clock("00:00", "America/Santiago"), at("2027-09-04T12:00:00Z"))),
		"2027-09-05T04:00:00.000Z",
	);
});

it("counts weekdays in its own zone, not in UTC", () => {
	// Friday evening in New York is Saturday in UTC.
	assert.deepEqual(times(clock("21:00", "America/New_York", ...WEEKDAYS), "2027-01-08T12:00:00Z", 2), [
		"2027-01-09T02:00:00.000Z",
		"2027-01-12T02:00:00.000Z",
	]);
	// Its one weekday, the time gone by: a week later.
	assert.equal(iso(firstTime(clock("09:00", "UTC", "mon"), at("2027-01-04T09:00:00Z"))), "2027-01-11T09:00:00.000Z");
});

it("makes one time of all that were missed, on the same slots", () => {
	const hourly: When = { kind: "every", minutes: 60 };
	assert.equal(iso(firstTime(hourly, at("2027-01-01T10:20:00Z"))), "2027-01-01T11:20:00.000Z");
	const due = at("2027-01-01T11:20:00Z");
	assert.equal(iso(nextTime(hourly, due, due)), "2027-01-01T12:20:00.000Z");
	assert.equal(iso(nextTime(hourly, due, at("2027-01-04T15:00:00Z"))), "2027-01-04T15:20:00.000Z");
	const nine = clock("09:00", "Europe/Madrid", ...WEEKDAYS);
	assert.equal(
		iso(nextTime(nine, at("2027-01-01T08:00:00Z"), at("2027-01-06T12:00:00Z"))),
		"2027-01-07T08:00:00.000Z",
	);
	assert.equal(nextTime({ kind: "once", day: "2027-01-01", time: "09:00", zone: "UTC" }, due, due), 0);
});

it("takes a single time that is ahead, within a year, on a day and in a zone that exist", () => {
	const now = at("2027-01-01T10:00:00Z");
	const once = (day: string, time = "09:00", zone = "Europe/Madrid"): When => ({ kind: "once", day, time, zone });
	assert.equal(iso(firstTime(once("2027-07-01"), now)), "2027-07-01T07:00:00.000Z");
	assert.throws(() => firstTime(once("2027-01-01"), now), /has passed/);
	assert.throws(() => firstTime(once("2028-06-01"), now), /a year ahead/);
	assert.throws(() => checkWhen(once("2027-02-30")), /no day of the calendar/);
	assert.throws(() => checkWhen(once("2027-02-03", "09:00", "Europe/Nowhere")), /no time zone/);
	assert.throws(() => checkWhen(clock("09:00", "Madrid")), /no time zone/);
});
