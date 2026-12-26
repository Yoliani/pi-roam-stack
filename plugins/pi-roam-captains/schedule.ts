// When a reminder on a clock comes: a time of day, on some weekdays, in a time zone. The rule is the wall clock's, so it
// keeps its hour when the clocks change. Pure: no clock of its own.

/// <reference lib="esnext.temporal" />

import { arr, invalid, oneOf, type Static, str } from "@earendil-works/pi-roam/v1";

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;

/** Weekdays, at least one. */
export const Days = arr(oneOf(...DAYS), { min: 1, max: 7 });

/** A time of day, `09:00`. */
export const Time = str({ pattern: "^([01][0-9]|2[0-3]):[0-5][0-9]$" });

/** A time zone's name, `Europe/Madrid`. */
export const Zone = str({ min: 1, max: 100 });

/** A time on a clock; `days: null`: once, at the next such time. */
export type Schedule = {
	readonly time: string;
	readonly days: Static<typeof Days> | null;
	readonly timezone: string;
};

/** When a reminder comes first, and what makes it come again: every so many ms, a schedule, or neither. */
type When = { readonly at: number; readonly every: number | null; readonly schedule: Schedule | null };

/** What an agent may say of a reminder's time. */
type Asked = {
	readonly minutes?: number | undefined;
	readonly repeat?: number | undefined;
	readonly time?: string | undefined;
	readonly days?: Static<typeof Days> | undefined;
	readonly timezone?: string | undefined;
};

const MINUTE = 60_000;

/** `asked` as a reminder stores it; refused unless it says one of the two: `minutes` from `now`, or a `time`. */
export function whenOf({ minutes, repeat, time, days, timezone }: Asked, now: number): When {
	if ((minutes === undefined) === (time === undefined))
		throw invalid("args", "captains: give either `minutes` (from now) or `time` (of day)");
	if (minutes !== undefined) {
		if (days !== undefined || timezone !== undefined)
			throw invalid("args", "captains: `days` and `timezone` go with `time`, not with `minutes`");
		return { at: now + minutes * MINUTE, every: repeat === undefined ? null : repeat * MINUTE, schedule: null };
	}
	if (repeat !== undefined) throw invalid("args", "captains: `repeat` goes with `minutes`; with `time`, give `days`");
	const schedule = { time: time!, days: days ?? null, timezone: zoneOf(timezone) };
	return { at: nextTime(schedule, now), every: null, schedule };
}

/** The first time after `after` that `schedule` names. A time the clocks skip that day comes as much later. */
export function nextTime({ time, days, timezone }: Schedule, after: number): number {
	const today = Temporal.Instant.fromEpochMilliseconds(after).toZonedDateTimeISO(timezone).toPlainDate();
	// Its one weekday may be today with the time gone by: then a week from now.
	for (let ahead = 0; ahead <= 8; ahead++) {
		const day = today.add({ days: ahead });
		if (days !== null && !days.includes(DAYS[day.dayOfWeek - 1]!)) continue;
		const at = day.toZonedDateTime({ timeZone: timezone, plainTime: time }).epochMilliseconds;
		if (at > after) return at;
	}
	throw new Error(`captains: no time follows ${after}`);
}

/** Time zone `asked`, else this Pi's own. */
function zoneOf(asked: string | undefined): string {
	const zone = asked ?? Temporal.Now.timeZoneId();
	try {
		Temporal.Instant.fromEpochMilliseconds(0).toZonedDateTimeISO(zone);
	} catch {
		throw invalid("args", `captains: "${zone}" is no time zone; give a name such as "Europe/Madrid"`);
	}
	return zone;
}
