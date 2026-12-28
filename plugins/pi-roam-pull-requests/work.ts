// What the tab writes in the composer for the agent, in English as all an agent reads. Names on GitHub are anybody's
// words: they go in short and on one line, and a review's text stays out, for the agent to read there.

import type { PullDetail } from "./contract.ts";

/** How many checks or threads are named; the agent finds the others itself. */
const NAMED = 10;

/** A name of GitHub's on one line, cut short. */
export const plain = (name: string) => name.replace(/\s+/g, " ").trim().slice(0, 100);
export const listed = (names: readonly string[]) =>
	[...names.slice(0, NAMED).map(plain), ...(names.length > NAMED ? [`${names.length - NAMED} more`] : [])].join(", ");

/** Work left on an open pull request; a part is absent while there is none of it. */
export type Work = { readonly checks?: string; readonly conflicts?: string; readonly threads?: string };

export function workOn({ url, base, state, conflicts, allChecks, said }: PullDetail): Work {
	if (state === "merged" || state === "closed") return {};
	const failing = allChecks.filter((check) => check.state === "failing");
	const open = said.filter((each) => each.kind === "thread" && each.resolved !== true);
	return {
		...(failing.length === 0
			? {}
			: {
					checks: `Checks fail on ${url}: ${listed(failing.map(({ group, name }) => (group === "" ? name : `${group} / ${name}`)))}. Read their logs, find the cause and fix it.`,
				}),
		...(conflicts ? { conflicts: `${url} has conflicts with its base branch ${plain(base)}. Resolve them.` } : {}),
		...(open.length === 0
			? {}
			: {
					threads: `${url} has unresolved review threads: ${listed(open.map(({ path, line }) => `${path ?? "?"}${line === undefined ? "" : `:${line}`}`))}. Read each on GitHub and address it.`,
				}),
	};
}
