// Why a session is not simply archived, and what follows from it: pure, so every rule is tested without a server.
// Archiving stops a session's work, so whatever isn't plainly finished has a reason here.

import { oneOf, type Static } from "@earendil-works/pi-roam/v1";

/**
 * In the order they are said, the first being the one a list shows.
 *
 * `working`: something runs or is queued, a command in the background too; `crew`: a captain's chat or crew; `denied`: the person may not archive there;
 * `kept`: they marked it so. `asks`: a question or an approval waits; `failed`; `unseen`: an answer they haven't seen;
 * `pinned`; `snoozed`: they put it off until later; `back`: it came back from that and they haven't opened it;
 * `snoozeUnsure`: whether they did can't be read; `open`: on someone's page; `wakes`: something is to wake it; `terminal`: a terminal was used in it;
 * `handed`: it holds a conversation with another coding agent; `question`: its last answer asks something; `recent`:
 * something is new since the days the rule waits; `unsure`: what wakes it, or runs in it,
 * can't be known.
 */
export const REASONS = [
	"working",
	"crew",
	"denied",
	"kept",
	"asks",
	"failed",
	"unseen",
	"pinned",
	"snoozed",
	"back",
	"snoozeUnsure",
	"open",
	"wakes",
	"terminal",
	"handed",
	"question",
	"unsure",
	"recent",
] as const;
export const Reason = oneOf(...REASONS);
export type Reason = Static<typeof Reason>;

/** Never archived here, also not by hand: the person ends the reason first, or uses Pi's own Archive. */
const FIXED: ReadonlySet<Reason> = new Set(["working", "crew", "denied", "kept"]);
export const isFixed = (why: readonly Reason[]): boolean => why.some((reason) => FIXED.has(reason));

/** `found` in the order it is said, each once. */
export const inOrder = (found: Iterable<Reason>): Reason[] => {
	const all = new Set(found);
	return REASONS.filter((reason) => all.has(reason));
};

/** What of `why` a person didn't agree to: they saw and ticked `accepted`, which never covers a fixed reason. */
export const beyond = (why: readonly Reason[], accepted: readonly Reason[]): Reason[] =>
	why.filter((reason) => FIXED.has(reason) || !accepted.includes(reason));

/** What a session's row says of it, as its person sees it. */
export type Facts = {
	readonly attention: string;
	/** The main conversation's run, and how many conversations work; `undefined`: it said nothing yet. */
	readonly run?: string | undefined;
	readonly busy?: number | undefined;
	readonly answeredAt: number;
	/** The newest answer the person saw; `undefined`: they never opened it. */
	readonly readAt: number | undefined;
	readonly pinned: boolean;
	readonly kept: boolean;
};

export function reasonsIn({ attention, run, busy, answeredAt, readAt, pinned, kept }: Facts): Reason[] {
	const found: Reason[] = [];
	if (attention === "working" || run === "busy" || (busy ?? 0) > 0) found.push("working");
	if (attention === "needs-you") found.push("asks");
	if (attention === "failed" || run === "failed") found.push("failed");
	if (answeredAt > (readAt ?? 0)) found.push("unseen");
	if (pinned) found.push("pinned");
	if (kept) found.push("kept");
	return found;
}

const DAY = 24 * 60 * 60_000;

/** Whether nothing was new for `days` days at `now`: since it was last active, and since it was `known` to be there. */
export const isStill = (touchedAt: number, since: number, days: number, now: number): boolean =>
	Math.max(touchedAt, since) <= now - days * DAY;

/**
 * Whether `text` ends by asking something: a question mark in its last two paragraphs, a list counting with the one
 * before it. Those in code and addresses don't count. A question that asks nobody only leaves a session where it is.
 * From this repository's Automations plugin.
 */
export function endsAsking(text: string): boolean {
	const plain = text
		.replace(/```[\s\S]*?(```|$)/g, " ")
		.replace(/`[^`\n]*`/g, " ")
		.replace(/https?:\/\/[^\s)>\]]+/g, " ");
	const blocks = plain.split(/\n\s*\n/).filter((block) => block.trim() !== "");
	let whole = 0;
	for (const block of blocks.reverse()) {
		if (/[?？؟]/.test(block)) return true;
		if (!/^\s*([-*+•]|\d+[.)])\s/.test(block) && ++whole === 2) return false;
	}
	return false;
}
