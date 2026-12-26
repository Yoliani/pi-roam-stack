// What a goal's numbers say, for the server, the prompts and the page. Pure.

import type { Goal, GoalTerms } from "./contract.ts";

/** What is wrong with `terms` as an agent is told it; `undefined`: nothing. */
export function wrongIn({ metric }: GoalTerms): string | undefined {
	if (metric === null) return undefined;
	const { baseline, target, direction } = metric;
	if (direction === "up" ? target > baseline : target < baseline) return undefined;
	return `a metric that goes ${direction} needs a target ${direction === "up" ? "above" : "below"} its baseline`;
}

/** Whether `goal` is reached, by its captain's newest word: its number, all its parts, or that it is met. */
export function isReached({ terms: { metric, parts }, value, done, met }: Goal): boolean {
	if (met) return true;
	if (metric === null) return parts !== null && done >= parts;
	return value !== null && (metric.direction === "up" ? value >= metric.target : value <= metric.target);
}

/** How far `goal` is, 0 to 1: its number's way from baseline to target, else its parts; `undefined`: it counts neither. */
export function shareOf({ terms: { metric, parts }, value, done }: Goal): number | undefined {
	if (metric !== null) {
		const way = ((value ?? metric.baseline) - metric.baseline) / (metric.target - metric.baseline);
		return Math.min(1, Math.max(0, way));
	}
	return parts === null ? undefined : Math.min(1, done / parts);
}

/** Whether `goal`'s crew may start no more sessions: it spent the budget. */
export const isSpent = ({ terms, spent }: Pick<Goal, "terms" | "spent">): boolean =>
	terms.budget !== null && spent >= terms.budget;

/** The goal at work or paused, and the one proposed, among `goals`. */
export function openIn(goals: readonly Goal[]): { readonly running?: Goal; readonly proposed?: Goal } {
	const running = goals.find(({ status }) => status === "active" || status === "paused");
	const proposed = goals.find(({ status }) => status === "proposed");
	return { ...(running && { running }), ...(proposed && { proposed }) };
}
