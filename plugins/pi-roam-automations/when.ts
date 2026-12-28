// When an automation runs: once, every so many minutes, on a clock (a time of day on some weekdays, in a time zone), or
// when something happens on GitHub (`github.ts`), which has no time of its own (`NEVER`) until it did.
// A clock's rule is the wall clock's, so it keeps its hour when the clocks change. Runs missed while the Pi was off come
// as one: the next time is always the first after now. Pure, but for the time zones: no clock of its own.
//
// The clock's arithmetic is adapted from this repository's Captains plugin; `every`'s slots follow badlogic's
// pi-roam-automation (see LICENSE).

/// <reference lib="esnext.temporal" />

import { arr, int, invalid, lit, obj, oneOf, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";

/** The weekdays, Monday first. */
export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

/** The shortest time between two runs, in minutes: each one costs a model's answer. */
export const EVERY_MIN = 15;

/** The longest time between two runs, in minutes: 90 days. */
export const EVERY_MAX = 90 * 24 * 60;

/** How far ahead a single run may be, in ms: a year. */
const AHEAD_MAX = 366 * 24 * 60 * 60_000;

/** No next run: a single run that is over, or one that waits for GitHub. */
export const NEVER = 0;

const MINUTE = 60_000;

/** Weekdays, at least one. */
export const Days = arr(oneOf(...DAYS), { min: 1, max: 7 });

/** A time of day, `09:00`. */
export const Time = str({ pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$" });

/** A day, `2027-01-05`. */
export const Day = str({ pattern: "^20[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$" });

/** A time zone's name, `Europe/Madrid`. */
export const Zone = str({ min: 1, max: 100 });

const Once = obj({ kind: lit("once"), day: Day, time: Time, zone: Zone });
const Clock = obj({ kind: lit("clock"), time: Time, days: Days, zone: Zone });

const Every = obj({ kind: lit("every"), minutes: int({ min: EVERY_MIN, max: EVERY_MAX }) });

/** By the time alone: all that agents may set or propose. */
export const TimedWhen = union([Once, Every, Clock]);
export type TimedWhen = Static<typeof TimedWhen>;

/**
 * When something happens in a repository on GitHub. `checks`: checks fail on its default branch or an open pull request,
 * or on `branch` alone; `review`: the account of this Pi's `gh` is asked for a review.
 */
export const GitHubWhen = obj({
	kind: lit("github"),
	host: str({ max: 253, pattern: "^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$" }),
	owner: str({ max: 100, pattern: "^[A-Za-z0-9][A-Za-z0-9_.-]*$" }),
	repo: str({ max: 100, pattern: "^[A-Za-z0-9_.-]+$" }),
	event: oneOf("checks", "review"),
	branch: str({ max: 200, pattern: "^[^\\s~^:?*\\[\\\\]*$" }),
});
export type GitHubWhen = Static<typeof GitHubWhen>;

/** When an automation runs. */
export const When = union([Once, Every, Clock, GitHubWhen]);
export type When = Static<typeof When>;

/** When a reminder comes: it starts nothing, so no shortest time bounds it. */
export const ReminderWhen = union([Once, Clock]);
export type ReminderWhen = Static<typeof ReminderWhen>;

const STORED = [
	obj({ kind: lit("once"), day: str(), time: str(), zone: str() }),
	obj({ kind: lit("every"), minutes: int() }),
	obj({ kind: lit("clock"), time: str(), days: arr(oneOf(...DAYS)), zone: str() }),
] as const;

/** `TimedWhen` as a column keeps it: without the bounds, which the wire checks. All there was before version 0.3.0. */
export const StoredTimedWhen = union([...STORED]);

/** `When` as a column keeps it. */
export const StoredWhen = union([
	...STORED,
	obj({
		kind: lit("github"),
		host: str(),
		owner: str(),
		repo: str(),
		event: oneOf("checks", "review"),
		branch: str(),
	}),
]);

/** Refused unless `when`'s time zone and day exist. */
export function checkWhen(when: When): void {
	if (when.kind === "every" || when.kind === "github") return;
	try {
		Temporal.Instant.fromEpochMilliseconds(0).toZonedDateTimeISO(when.zone);
	} catch {
		throw invalid("args", `automations: "${when.zone}" is no time zone; give a name such as "Europe/Madrid"`, {
			message: messages.message("noZone", when.zone),
		});
	}
	if (when.kind === "once") momentOf(when.day, when.time, when.zone);
}

/** The moment of `time` on `day` in `zone`: one the clocks skip comes as much later, one they repeat is the first. */
export function momentOf(day: string, time: string, zone: string): number {
	try {
		return Temporal.PlainDate.from(day, { overflow: "reject" }).toZonedDateTime({ timeZone: zone, plainTime: time })
			.epochMilliseconds;
	} catch {
		throw invalid("args", `automations: ${day} is no day of the calendar`, { message: messages.message("noDay") });
	}
}

/** The first run of `when`, set at `now`: a single run's time must be ahead, at most a year. */
export function firstTime(when: When, now: number): number {
	if (when.kind === "github") return NEVER;
	if (when.kind !== "once") return nextTime(when, NEVER, now);
	const at = momentOf(when.day, when.time, when.zone);
	if (at <= now)
		throw invalid("args", "automations: that time has passed: give a later one", {
			message: messages.message("timePassed"),
		});
	if (at - now > AHEAD_MAX)
		throw invalid("args", "automations: a run can be set at most a year ahead", {
			message: messages.message("tooFarAhead"),
		});
	return at;
}

/**
 * The run after `now` of `when`, whose last one was due at `due` (`NEVER`: none yet). However many were missed in
 * between, it is one; a single run has none after it.
 */
export function nextTime(when: When, due: number, now: number): number {
	switch (when.kind) {
		case "once":
		case "github":
			return NEVER;
		case "every": {
			const every = when.minutes * MINUTE;
			if (due === NEVER) return now + every;
			// Its own slots, so a run started late doesn't move the later ones.
			return due > now ? due : due + (Math.floor((now - due) / every) + 1) * every;
		}
		case "clock":
			return nextOnClock(when, now);
	}
}

/** `time` on the day after that of `now` in `zone`. */
export function tomorrowAt(time: string, now: number, zone: string): number {
	const today = Temporal.Instant.fromEpochMilliseconds(now).toZonedDateTimeISO(zone).toPlainDate();
	return momentOf(today.add({ days: 1 }).toString(), time, zone);
}

/** The first time after `after` that clock `when` names. */
function nextOnClock({ time, days, zone }: Extract<When, { kind: "clock" }>, after: number): number {
	const today = Temporal.Instant.fromEpochMilliseconds(after).toZonedDateTimeISO(zone).toPlainDate();
	// Its one weekday may be today with the time gone by: then a week from now.
	for (let ahead = 0; ahead <= 8; ahead++) {
		const day = today.add({ days: ahead });
		if (!days.includes(DAYS[day.dayOfWeek - 1]!)) continue;
		const at = momentOf(day.toString(), time, zone);
		if (at > after) return at;
	}
	throw new Error(`automations: no time follows ${after}`);
}

/** The next `count` runs of `when`, set at `now`. */
export function nextTimes(when: When, now: number, count: number): number[] {
	if (when.kind === "github") return [];
	const times = [firstTime(when, now)];
	while (when.kind !== "once" && times.length < count) times.push(nextTime(when, times.at(-1)!, times.at(-1)!));
	return times;
}

/** `when` in English, for agents. */
export function whenText(when: When): string {
	switch (when.kind) {
		case "once":
			return `once on ${when.day} at ${when.time} (${when.zone})`;
		case "every":
			return `every ${when.minutes} minutes`;
		case "clock":
			return `at ${when.time} on ${when.days.join(", ")} (${when.zone})`;
		case "github":
			return `on GitHub: ${when.event} in ${when.owner}/${when.repo}`;
	}
}
