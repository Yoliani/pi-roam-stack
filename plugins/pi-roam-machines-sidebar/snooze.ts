// Snoozing a session: a person's own marks on it say since when and until when, and everything else follows from what
// the session's row says now. Nothing has to run for a session to come back, so none is lost to a restart, to a time that
// passed while Pi was off or to a page that was closed. Whatever can't be told, or read, shows the session. Pure
// functions, tested without a page.

import { bool, checkValue, int, lit, obj, oneOf, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { machinesPlugin } from "./plugin.ts";

/** Whether the person snoozed it, or it came back and they haven't opened it: what `SnoozedSessions` lists by. */
export const Snoozed = machinesPlugin.mark("snoozed", bool(), false);
/** Their `Terms`, as JSON: a mark is a flag, a number or a text. Without readable ones a session isn't snoozed. */
export const SnoozeTerms = machinesPlugin.mark("snooze", str({ max: 300 }), "");

/** Why a session came back: it asks, it failed, it has a new answer, its time came, or the person said so. */
const Why = oneOf("asks", "failed", "answer", "time", "hand");
export type Why = Static<typeof Why>;

const Terms = union([
	obj({
		kind: lit("until"),
		at: int(),
		/** `0`: only until it needs them. */
		until: int(),
		/** Its newest answer then: a newer one brings it back. */
		answered: int(),
	}),
	obj({ kind: lit("back"), why: Why }),
]);
export type Terms = Static<typeof Terms>;

export type Snooze =
	| { readonly kind: "none" }
	| { readonly kind: "snoozed"; readonly at: number; readonly until: number }
	| {
			readonly kind: "back";
			readonly why: Why;
			/** Whether its mark says so already: else it would go again once a question is answered. */
			readonly kept: boolean;
	  };

/** What of a session's row this reads. */
export type Facts = {
	readonly marks: Readonly<Record<string, unknown>>;
	readonly attention: string;
	readonly summary: Readonly<Record<string, unknown>> | null;
};

export const NONE: Snooze = { kind: "none" };
const HOUR = 3_600_000;

export function termsOf(marks: Facts["marks"]): Terms | undefined {
	const text = marks[SnoozeTerms.name];
	if (marks[Snoozed.name] !== true || typeof text !== "string") return undefined;
	try {
		const terms: unknown = JSON.parse(text);
		// Cast: just checked.
		return checkValue(Terms, terms) === undefined ? (terms as Terms) : undefined;
	} catch {
		return undefined;
	}
}

export function answeredOf({ summary }: Pick<Facts, "summary">): number {
	const at = summary?.answeredAt;
	return typeof at === "number" ? at : 0;
}

/** What in it waits for the person now; such a session can't be snoozed. */
export function needOf({ attention }: Pick<Facts, "attention">, asks: boolean): "asks" | "failed" | undefined {
	if (asks || attention === "needs-you") return "asks";
	return attention === "failed" ? "failed" : undefined;
}

/** How a session stands at `now`. `asks`: whether it waits for this person's answer; `undefined`: that can't be told. */
export function snoozeOf(row: Facts, asks: boolean | undefined, now: number): Snooze {
	const terms = termsOf(row.marks);
	if (terms === undefined) return NONE;
	if (terms.kind === "back") return { kind: "back", why: terms.why, kept: true };
	const { at, until, answered } = terms;
	const need = needOf(row, asks === true);
	if (need !== undefined) return { kind: "back", why: need, kept: false };
	// An agent often asks in plain words, or with a form that ends its turn: for Pi both are answers like any other.
	if (answeredOf(row) > answered) return { kind: "back", why: "answer", kept: false };
	// The clock went back by more than two devices' clocks differ: its time may never come.
	if ((until !== 0 && now >= until) || now < at - HOUR) return { kind: "back", why: "time", kept: false };
	return asks === undefined ? NONE : { kind: "snoozed", at, until };
}

export const sameSnooze = (a: Snooze, b: Snooze): boolean => JSON.stringify(a) === JSON.stringify(b);

export type ChoiceId = "hour" | "evening" | "tomorrow" | "monday" | "needed";
export type Choice = { readonly id: ChoiceId; readonly until: number };

const EVENING = 18;
const MORNING = 9;

/** `days` after the day of `now`, at `hour` by the clock there: right also where the clocks change in between. */
function dayAt(now: number, days: number, hour: number): number {
	const day = new Date(now);
	return new Date(day.getFullYear(), day.getMonth(), day.getDate() + days, hour).getTime();
}

/** The times offered at `now`: this evening while it is an hour off, and next Monday unless that is tomorrow. */
export function choicesAt(now: number): Choice[] {
	const evening = dayAt(now, 0, EVENING);
	const toMonday = (8 - new Date(now).getDay()) % 7 || 7;
	return [
		{ id: "hour", until: now + HOUR },
		...(evening - now >= HOUR ? [{ id: "evening" as const, until: evening }] : []),
		{ id: "tomorrow", until: dayAt(now, 1, MORNING) },
		...(toMonday === 1 ? [] : [{ id: "monday" as const, until: dayAt(now, toMonday, MORNING) }]),
		{ id: "needed", until: 0 },
	];
}

/** How a time to come is said: by its hour today, its weekday within the week, else its date. */
export type Form = "hour" | "weekday" | "date";
export function formOf(at: number, now: number): Form {
	return at < dayAt(now, 1, 0) ? "hour" : at < dayAt(now, 7, 0) ? "weekday" : "date";
}

const two = (value: number) => String(value).padStart(2, "0");
/** The day and the time of `at`, as their fields take them. */
export function fieldsOf(at: number): { readonly day: string; readonly time: string } {
	const date = new Date(at);
	return {
		day: `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`,
		time: `${two(date.getHours())}:${two(date.getMinutes())}`,
	};
}

/** The time those fields say; `undefined`: none, or one that has passed. */
export function timeOf(day: string, time: string, now: number): number | undefined {
	const at = new Date(`${day}T${time}`).getTime();
	return Number.isFinite(at) && at > now ? at : undefined;
}
