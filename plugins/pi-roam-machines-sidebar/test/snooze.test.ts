// When a snoozed session is hidden and when it is back, over everything that may bring it back; and the times offered.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import {
	answeredOf,
	choicesAt,
	type Facts,
	fieldsOf,
	formOf,
	NONE,
	Snoozed,
	SnoozeTerms,
	snoozeOf,
	type Terms,
	timeOf,
} from "../snooze.ts";

const HOUR = 3_600_000;
const zone = process.env.TZ;
afterEach(() => {
	if (zone === undefined) delete process.env.TZ;
	else process.env.TZ = zone;
});

const NOW = Date.UTC(2027, 0, 5, 10);
const UNTIL: Terms = { kind: "until", at: NOW, until: NOW + HOUR, answered: 50 };
const row = (terms: unknown, more: Partial<Facts> = {}): Facts => ({
	marks: { [Snoozed.name]: true, [SnoozeTerms.name]: typeof terms === "string" ? terms : JSON.stringify(terms) },
	attention: "none",
	summary: { answeredAt: 50 },
	...more,
});
const why = (facts: Facts, asks: boolean | undefined = false, now = NOW) => {
	const snooze = snoozeOf(facts, asks, now);
	return snooze.kind === "back" ? snooze.why : snooze.kind;
};

it("hides a snoozed session while nothing in it needs the person, also at work", () => {
	assert.deepEqual(snoozeOf(row(UNTIL), false, NOW), { kind: "snoozed", at: NOW, until: NOW + HOUR });
	assert.equal(why(row(UNTIL, { attention: "working" })), "snoozed");
	assert.equal(why(row({ ...UNTIL, until: 0 }), false, NOW + 1_000 * HOUR), "snoozed");
});

it("brings it back when it asks, fails, or has an answer newer than the snooze", () => {
	assert.equal(why(row(UNTIL), true), "asks");
	assert.equal(why(row(UNTIL, { attention: "needs-you" })), "asks");
	assert.equal(why(row(UNTIL, { attention: "failed" })), "failed");
	assert.equal(why(row(UNTIL, { summary: { answeredAt: 51 } })), "answer");
	// At work and asking: a subagent, or a tool that waits for an approval.
	assert.equal(why(row(UNTIL, { attention: "working" }), true), "asks");
	for (const until of [0, NOW + HOUR]) assert.equal(why(row({ ...UNTIL, until }), true), "asks");
});

it("brings it back once its time has come, however long ago, and when the clock was turned back", () => {
	assert.equal(why(row(UNTIL), false, NOW + HOUR - 1), "snoozed");
	assert.equal(why(row(UNTIL), false, NOW + HOUR), "time");
	assert.equal(why(row(UNTIL), false, NOW + 900 * HOUR), "time");
	// Two devices' clocks differ by a little.
	assert.equal(why(row(UNTIL), false, NOW - 60_000), "snoozed");
	assert.equal(why(row(UNTIL), false, NOW - 2 * HOUR), "time");
	assert.equal(why(row({ ...UNTIL, until: 0 }), false, NOW - 2 * HOUR), "time");
});

it("shows it whenever something can't be told or read", () => {
	assert.deepEqual(snoozeOf(row(UNTIL), undefined, NOW), NONE);
	assert.equal(why(row(UNTIL, { attention: "failed" }), undefined), "failed");
	for (const bad of ["", "no JSON", "null", { kind: "later" }, { ...UNTIL, until: "x" }, { kind: "back", why: "?" }])
		assert.equal(why(row(bad)), "none", JSON.stringify(bad));
	const { marks } = row(UNTIL);
	assert.equal(why(row(UNTIL, { marks: { ...marks, [Snoozed.name]: false } })), "none");
	assert.equal(why(row(UNTIL, { marks: { [Snoozed.name]: true } })), "none");
	assert.equal(answeredOf({ summary: null }), 0);
});

it("stays back until it is opened, whatever happens meanwhile", () => {
	assert.deepEqual(snoozeOf(row({ kind: "back", why: "asks" }), false, NOW), {
		kind: "back",
		why: "asks",
		kept: true,
	});
	assert.deepEqual(snoozeOf(row(UNTIL), true, NOW), { kind: "back", why: "asks", kept: false });
});

const offered = (now: number) =>
	Object.fromEntries(choicesAt(now).map(({ id, until }) => [id, until === 0 ? "" : fieldsOf(until)]));

it("offers this evening while it is ahead, and next Monday unless that is tomorrow", () => {
	process.env.TZ = "Europe/Madrid";
	// A Tuesday.
	assert.deepEqual(offered(new Date(2027, 0, 5, 10, 20).getTime()), {
		hour: { day: "2027-01-05", time: "11:20" },
		evening: { day: "2027-01-05", time: "18:00" },
		tomorrow: { day: "2027-01-06", time: "09:00" },
		monday: { day: "2027-01-11", time: "09:00" },
		needed: "",
	});
	assert.ok(!("evening" in offered(new Date(2027, 0, 5, 17, 30).getTime())));
	const sunday = offered(new Date(2027, 0, 10, 12).getTime());
	assert.ok(!("monday" in sunday));
	assert.deepEqual(sunday.tomorrow, { day: "2027-01-11", time: "09:00" });
	const monday = offered(new Date(2027, 0, 11, 12).getTime());
	assert.deepEqual(monday.monday, { day: "2027-01-18", time: "09:00" });
});

it("means nine in the morning also over the night the clocks change", () => {
	process.env.TZ = "Europe/Madrid";
	// Clocks go forward on 28 March 2027 and back on 31 October 2027, each a Sunday.
	for (const [saturday, hours] of [
		[new Date(2027, 2, 27, 9), 23],
		[new Date(2027, 9, 30, 9), 25],
	] as const) {
		const tomorrow = choicesAt(saturday.getTime()).find(({ id }) => id === "tomorrow")!.until;
		assert.equal(fieldsOf(tomorrow).time, "09:00");
		assert.equal((tomorrow - saturday.getTime()) / HOUR, hours);
	}
	// An hour is an hour, and a time that the clocks leave out is still a time to come.
	const night = new Date(2027, 2, 28, 1, 30).getTime();
	assert.deepEqual(fieldsOf(choicesAt(night)[0]!.until), { day: "2027-03-28", time: "03:30" });
	assert.ok(timeOf("2027-03-28", "02:30", night)! > night);
});

it("keeps the moment, not the hour, in another time zone", () => {
	process.env.TZ = "Europe/Madrid";
	const until = timeOf("2027-01-06", "09:00", NOW)!;
	process.env.TZ = "America/Bogota";
	assert.deepEqual(fieldsOf(until), { day: "2027-01-06", time: "03:00" });
	assert.equal(why(row({ ...UNTIL, until }), false, until - 1), "snoozed");
	assert.equal(why(row({ ...UNTIL, until }), false, until), "time");
});

it("takes no time that has passed or is none", () => {
	process.env.TZ = "UTC";
	assert.equal(timeOf("2027-01-05", "10:00", NOW), undefined);
	assert.equal(timeOf("2027-01-05", "10:01", NOW), NOW + 60_000);
	for (const [day, time] of [
		["", "10:00"],
		["2027-01-06", ""],
		["2027-02-31", "x"],
	] as const)
		assert.equal(timeOf(day, time, NOW), undefined);
});

it("says a time by its hour today, its weekday this week, else its date", () => {
	process.env.TZ = "UTC";
	assert.equal(formOf(Date.UTC(2027, 0, 5, 23, 59), NOW), "hour");
	assert.equal(formOf(Date.UTC(2027, 0, 6), NOW), "weekday");
	assert.equal(formOf(Date.UTC(2027, 0, 11, 9), NOW), "weekday");
	assert.equal(formOf(Date.UTC(2027, 0, 12, 9), NOW), "date");
});
