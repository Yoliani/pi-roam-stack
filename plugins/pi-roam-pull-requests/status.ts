// The one thing to know about a pull request now, and which of several come first. Pure. The orders follow Martin
// Gratzer's pull-request plugin (MIT, see LICENSE).

import type { PullState, PullSummary } from "./contract.ts";

export type Status =
	| "merged"
	| "closed"
	| "failing"
	| "conflicts"
	| "changes"
	| "running"
	| "draft"
	| "waiting"
	| "approved"
	| "open";

/** An end first, then what blocks it, then what it waits for. */
export function statusOf({ state, checks, conflicts, review }: PullSummary): Status {
	if (isOver(state)) return state;
	if (checks === "failing") return "failing";
	if (conflicts) return "conflicts";
	if (review === "changes") return "changes";
	if (checks === "pending") return "running";
	if (state === "draft") return "draft";
	if (review === "required") return "waiting";
	return review === "approved" ? "approved" : "open";
}

export function isOver(state: PullState): state is "merged" | "closed" {
	return state === "merged" || state === "closed";
}

const BLOCKED: readonly Status[] = ["failing", "conflicts", "changes"];

/** The worst thing among `pulls` that needs someone, if any. */
export function worstOf(pulls: readonly PullSummary[]): Status | undefined {
	const all = pulls.map(statusOf);
	return BLOCKED.find((status) => all.includes(status));
}

/** The one worked on first: the open one `isBranch` names, then the open ones, then those that are over. */
export function inOrder<T extends { readonly pull: PullSummary }>(
	pulls: readonly T[],
	isBranch: (pull: PullSummary) => boolean,
): T[] {
	const rank = ({ pull }: T) => (isOver(pull.state) ? 2 : isBranch(pull) ? 0 : 1);
	return pulls.toSorted((a, b) => rank(a) - rank(b));
}
