// What the button and the panel say of the limits: pure.

import type { AgentId, AgentUsage, LimitWindow } from "./contract.ts";

/** Whole percent left. Rounded up from what is used, so a limit touched never shows as whole. */
export const leftOf = ({ used }: LimitWindow): number => 100 - Math.ceil(used);

/**
 * The limit with the least left at `now`, of every agent: the one to run out first. One past its reset is left out: it
 * started over since it was read (the reads after failed), so what is known of it is no longer so.
 */
export function tightest(
	usages: readonly AgentUsage[],
	now: number,
): { readonly usage: AgentUsage; readonly window: LimitWindow } | undefined {
	return usages
		.flatMap((usage) => usage.windows.map((window) => ({ usage, window })))
		.filter(({ window }) => window.resetsAt === undefined || window.resetsAt > now)
		.reduce<{ usage: AgentUsage; window: LimitWindow } | undefined>(
			(least, each) => (least === undefined || each.window.used > least.window.used ? each : least),
			undefined,
		);
}

/** The agents but `shown` with a limit at a tenth or less at `now`, each with the one it has least left of. */
export function nearlyOut(usages: readonly AgentUsage[], shown: AgentId, now: number) {
	return usages.flatMap((usage) => {
		const least = usage.agent === shown ? undefined : tightest([usage], now);
		return least !== undefined && toneOf(least.window) === "negative" ? [least] : [];
	});
}

/** How a limit's bar is coloured: from a quarter left, then a tenth. */
export function toneOf(window: LimitWindow): "neutral" | "warning" | "negative" {
	const left = leftOf(window);
	return left <= 10 ? "negative" : left <= 25 ? "warning" : "neutral";
}

export type Span = { readonly days: number; readonly hours: number; readonly minutes: number };

/** A time span in days, hours and minutes, rounded up to the minute. */
export function spanOf(ms: number): Span {
	const minutes = Math.max(0, Math.ceil(ms / 60_000));
	return { days: Math.floor(minutes / 1440), hours: Math.floor((minutes % 1440) / 60), minutes: minutes % 60 };
}
