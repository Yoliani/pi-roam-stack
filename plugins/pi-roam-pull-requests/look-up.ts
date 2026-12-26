// Which pull request each linked address and each folder's branch means, kept a while: many rows and pages ask alike.

import type { Problem, PullRef, PullSummary } from "./contract.ts";
import { type Gh, GhError } from "./gh.ts";
import { type Found, findPulls, once } from "./github.ts";
import { type Checkout, keyOf } from "./refs.ts";
import type { Remembered } from "./remembered.ts";
import { inOrder } from "./status.ts";

/** Looks `wanted` up, one request per host for all not remembered. */
export async function lookUp(
	gh: Gh,
	found: Remembered<Found>,
	wanted: readonly Checkout[],
	fresh: boolean,
): Promise<ReadonlyMap<string, Found>> {
	const unique = new Map(wanted.map((each) => [lookupKey(each), each]));
	// Taken at once: one remembered now may be past its time when GitHub has answered for the others.
	const answers = new Map<string, Promise<Found>>();
	const missing: Checkout[] = [];
	for (const [key, each] of unique) {
		const kept = fresh ? undefined : found.kept(key);
		if (kept === undefined) missing.push(each);
		else answers.set(key, kept);
	}
	for (const [host, each] of Map.groupBy(missing, (one) => (one.kind === "pull" ? one.ref.host : one.repo.host))) {
		const reading = findPulls(gh, host, each).catch((error: unknown) => {
			if (!(error instanceof GhError)) throw error;
			return each.map((): Found => ({ problem: error.problem }));
		});
		for (const [at, one] of each.entries()) {
			const key = lookupKey(one);
			answers.set(
				key,
				found.get(key, true, async () => (await reading)[at]!),
			);
		}
	}
	return new Map(await Promise.all([...answers].map(async ([key, answer]) => [key, await answer] as const)));
}

/** What a session has: those linked to it, those its branches had, and what is checked out where it works. */
export type Has = {
	readonly linked: readonly PullRef[];
	readonly worked: readonly PullRef[];
	readonly own: Checkout | undefined;
};

/** A session's pull requests out of `answers`, each once and in order, and its branch's among them. */
export function pullsOf(
	{ linked, worked, own }: Has,
	answers: ReadonlyMap<string, Found>,
): {
	readonly pulls: { readonly pull: PullSummary; readonly linked: boolean }[];
	readonly problem?: Problem;
	readonly branch: PullSummary | undefined;
} {
	const answered = (each: Checkout) => answers.get(lookupKey(each)) ?? {};
	const kept = (ref: PullRef) => ({ ...answered({ kind: "pull", ref }), linked: true });
	const branch = own === undefined ? {} : answered(own);
	// The first of two stands: a linked one stays linked on its branch, one only kept is the branch's while it is out.
	const each = [...linked.map(kept), { ...branch, linked: false }, ...worked.map(kept)];
	const problem = each.find((one) => one.problem !== undefined)?.problem;
	const pulls = once(each.flatMap(({ pull, linked }) => (pull === undefined ? [] : [{ pull, linked }])));
	const key = branch.pull === undefined ? undefined : keyOf(branch.pull.ref);
	return {
		pulls: inOrder(pulls, ({ ref }) => keyOf(ref) === key),
		branch: branch.pull,
		...(problem === undefined ? {} : { problem }),
	};
}

/** The pull request at `ref` as GitHub names it, read anew before it is linked; else why it can't be. */
export async function linkable(
	gh: Gh,
	found: Remembered<Found>,
	ref: PullRef,
): Promise<{ readonly ref: PullRef } | { readonly problem: Problem }> {
	const at: Checkout = { kind: "pull", ref };
	const { pull, problem } = (await lookUp(gh, found, [at], true)).get(lookupKey(at)) ?? {};
	return pull === undefined
		? { problem: problem ?? { kind: "failed", detail: "GitHub has no such pull request" } }
		: { ref: pull.ref };
}

export function lookupKey(each: Checkout): string {
	return each.kind === "pull" ? keyOf(each.ref) : JSON.stringify([each.repo, each.branch]);
}
