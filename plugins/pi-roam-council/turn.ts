// How far a question got: which calls it still lacks, and what asking somebody again drops. For the server, which makes
// the calls, and the page, which says how many they are.

import { epochOf } from "@earendil-works/pi-roam/v1";
import type { Answer, Turn } from "./contract.ts";

/** Fewer answers than this are no discussion. */
export const ANSWERS_MIN = 2;

/** A member who failed is out for the rest of the question. */
export const isOut = (turn: Turn, member: number): boolean =>
	turn.answers.some((answer) => answer.member === member && answer.state === "failed");

/** Member `member`'s last answer, before round `before` when given. */
export function latestOf(turn: Turn, member: number, before = Number.POSITIVE_INFINITY): Answer | undefined {
	return turn.answers
		.filter((answer) => answer.member === member && answer.state === "done" && answer.round < before)
		.sort((a, b) => b.round - a.round)[0];
}

/** The members still to be asked in round `round`. */
export const dueIn = (turn: Turn, round: number): number[] =>
	turn.members.flatMap((_, member) =>
		isOut(turn, member) || turn.answers.some((each) => each.member === member && each.round === round)
			? []
			: [member],
	);

export const answeredIn = (turn: Turn): number =>
	turn.members.filter((_, member) => latestOf(turn, member) !== undefined).length;

/**
 * `turn` under way again: without the failed answers of `member`, or of all who failed where too few are left, and
 * without the summary, which is written anew with what comes in.
 */
export function againOf(turn: Turn, member?: number): Turn {
	const isFew = turn.members.filter((_, at) => !isOut(turn, at)).length < ANSWERS_MIN;
	const dropped = turn.answers.filter(
		(answer) => answer.state === "failed" && (answer.member === member || (member === undefined && isFew)),
	);
	const spent = [...dropped, ...(turn.outcome === null ? [] : [turn.outcome])];
	return {
		...turn,
		answers: turn.answers.filter((answer) => !dropped.includes(answer)),
		outcome: null,
		state: "running",
		why: "",
		detail: "",
		spentBefore: turn.spentBefore + spent.reduce((sum, { cost }) => sum + cost, 0),
		endedAt: epochOf(0),
	};
}

/** How many calls `turn` still lacks, if none fails. */
export function callsLeft(turn: Turn): number {
	let calls = turn.outcome?.state === "done" ? 0 : 1;
	for (let round = 1; round <= turn.rounds; round++) calls += dueIn(turn, round).length;
	return calls;
}

/** What `turn` cost in dollars where that is known, and whether some of its calls have no price. */
export function spentIn(turn: Turn): { readonly cost: number; readonly unpriced: boolean } {
	const made = [...turn.answers, ...(turn.outcome === null ? [] : [turn.outcome])];
	return {
		cost: made.reduce((sum, { cost }) => sum + cost, turn.spentBefore),
		// One that was cut off may be charged, too: nobody says how much.
		unpriced:
			turn.state === "stopped" ||
			turn.state === "interrupted" ||
			made.some(({ state, why, cost }) => cost === 0 && (state === "done" || why === "slow")),
	};
}
