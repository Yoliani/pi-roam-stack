// What happens in a repository that somebody listens to: failed checks and reviews asked for, read in one request for
// all that is wanted of it. Pure but for that request. Nothing is remembered here: each read answers all there is.

import { type EpochMs, epochOf } from "@earendil-works/pi-roam/v1";
import type { Happened, Looked, Trouble, Want } from "./contract.server.ts";
import { type Gh, GhError } from "./gh.ts";
import { checkOf, nodes, type Raw, text } from "./github.ts";
import { keyOf } from "./refs.ts";
import { TOGETHER_MS, TRUSTED } from "./watch.ts";
import { plain } from "./work.ts";

/** The open pull requests read of a repository: those that changed last. */
export const PULLS = 30;

const CHECKS = `oid statusCheckRollup { contexts(first: 100) { nodes { __typename
	... on CheckRun { id name status conclusion completedAt checkSuite { workflowRun { workflow { name } } } }
	... on StatusContext { context state createdAt } } } }`;
const BRANCH = `name target { ... on Commit { ${CHECKS} } } associatedPullRequests(first: 5, states: OPEN) { nodes { number title } }`;
const ASKED = `reviewRequests(first: 50) { nodes { requestedReviewer { ... on User { login } } } }
	timelineItems(last: 20, itemTypes: REVIEW_REQUESTED_EVENT) { nodes { ... on ReviewRequestedEvent {
		id createdAt actor { login } requestedReviewer { ... on User { login } } } } }`;

/** The request for all of `wants`, which are of one repository. */
export function queryOf(wants: readonly Want[]): string {
	const [{ owner, repo }] = wants as [Want];
	const checks = wants.filter(({ event }) => event === "checks");
	const wide = checks.some(({ branch }) => branch === "");
	const review = wants.some(({ event }) => event === "review");
	const pulls =
		wide || review
			? `pullRequests(states: OPEN, first: ${PULLS}, orderBy: { field: UPDATED_AT, direction: DESC }) { nodes {
	number title headRefName isCrossRepository authorAssociation
	${wide ? `commits(last: 1) { nodes { commit { ${CHECKS} } } }` : ""} ${review ? ASKED : ""} } }`
			: "";
	return `{ viewer { login } repository(owner: ${text(owner)}, name: ${text(repo)}) { url
	${wide ? `defaultBranchRef { ${BRANCH} }` : ""}
	${branchesOf(wants)
		.map((name, at) => `b${at}: ref(qualifiedName: ${text(`refs/heads/${name}`)}) { ${BRANCH} }`)
		.join("\n\t")}
	${pulls} } }`;
}
const branchesOf = (wants: readonly Want[]) => [
	...new Set(wants.flatMap(({ event, branch }) => (event === "checks" && branch !== "" ? [branch] : []))),
];

/** Conclusions that are a failure. One that was cancelled, or waits for somebody, is not. */
const FAILED: readonly unknown[] = ["FAILURE", "TIMED_OUT", "STARTUP_FAILURE"];

/**
 * What GitHub answered to `queryOf(wants)`, for each of them. `watched`: the pull requests (`keyOf`) that Watch tells
 * their failed checks of.
 */
export function answersOf(
	wants: readonly Want[],
	data: Readonly<Record<string, unknown>>,
	watched: ReadonlySet<string>,
	now: number,
): Looked[] {
	const me = String((data.viewer as Raw | null)?.login ?? "").toLowerCase();
	const repository = (data.repository ?? {}) as Raw;
	const [at] = wants as [Want];
	const home = `https://${at.host}/${at.owner}/${at.repo}`;
	const isWatched = (number: number) => watched.has(keyOf({ ...at, number }));
	const pulls = nodes(repository.pullRequests);

	const failed = (
		commit: Raw | null | undefined,
		of: Pick<Happened, "number" | "title" | "branch">,
		told: boolean,
	) => {
		const all = nodes(commit?.statusCheckRollup?.contexts);
		const pending = all.some((each) => checkOf(each).state === "pending");
		return all.flatMap((each): Happened[] => {
			const { name, group, state } = checkOf(each);
			if (state !== "failing" || (each.__typename === "CheckRun" && !FAILED.includes(each.conclusion))) return [];
			const full = group === "" ? name : `${group} / ${name}`;
			const since = timeOf(each.completedAt ?? each.createdAt, now);
			return [
				{
					// A run done again has another id, so its failing again is news.
					id: String(each.id ?? `${commit?.oid}:${full}`),
					event: "checks",
					at: since,
					ready: !pending || now - since >= TOGETHER_MS,
					watched: told,
					name: plain(full),
					...of,
					by: "",
					// Not the address a check gives of itself: whoever runs it writes that.
					url: of.number === 0 ? `${home}/commit/${commit?.oid}` : `${home}/pull/${of.number}/checks`,
				},
			];
		});
	};
	const onBranch = (ref: Raw | null | undefined): Happened[] => {
		if (ref == null) return [];
		const own = nodes(ref.associatedPullRequests);
		const of = { number: own[0]?.number ?? 0, title: plain(own[0]?.title ?? ""), branch: plain(ref.name) };
		return failed(
			ref.target,
			of,
			own.some(({ number }) => isWatched(number)),
		);
	};
	const onPulls = (): Happened[] =>
		pulls
			// Anyone can open one from a fork and have its checks fail.
			.filter(
				({ isCrossRepository, authorAssociation }) => !isCrossRepository || TRUSTED.includes(authorAssociation),
			)
			.flatMap(({ commits, headRefName, number, title }) =>
				failed(
					nodes(commits)[0]?.commit,
					{ number, title: plain(title), branch: plain(headRefName) },
					isWatched(number),
				),
			);
	const asked = (): Happened[] =>
		pulls.flatMap(({ headRefName, number, reviewRequests, timelineItems, title }) => {
			const isMe = ({ requestedReviewer: who }: Raw) => String(who?.login ?? "").toLowerCase() === me;
			// Answered or taken back meanwhile: nobody waits for it.
			if (me === "" || !nodes(reviewRequests).some(isMe)) return [];
			const last = nodes(timelineItems).filter(isMe).at(-1);
			// By this very account: the person did it, or an agent that works with it.
			if (last === undefined || String(last.actor?.login ?? "").toLowerCase() === me) return [];
			return [
				{
					id: String(last.id),
					event: "review",
					at: timeOf(last.createdAt, now),
					ready: true,
					watched: false,
					name: "",
					number,
					title: plain(title),
					branch: plain(headRefName),
					by: plain(last.actor?.login ?? "ghost"),
					url: `${home}/pull/${number}`,
				},
			];
		});
	const named = branchesOf(wants);
	return wants.map(({ event, branch }) => {
		if (event === "review") return { happened: asked(), trouble: null };
		if (branch === "")
			return { happened: once([...onPulls(), ...onBranch(repository.defaultBranchRef)]), trouble: null };
		const ref = repository[`b${named.indexOf(branch)}`] as Raw | null | undefined;
		return ref == null
			? { happened: [], trouble: { kind: "noBranch", detail: "" } }
			: { happened: onBranch(ref), trouble: null };
	});
}

/** A branch and its pull request have the same checks: the first of two stands. */
const once = (all: readonly Happened[]) => [...Map.groupBy(all, ({ id }) => id).values()].map(([first]) => first!);
const timeOf = (at: unknown, now: number): EpochMs => {
	const time = Date.parse(String(at));
	return epochOf(Number.isNaN(time) ? now : time);
};

/** Reads what is there of `wants`, all of one repository, in one request. */
export async function readWants(
	gh: Gh,
	wants: readonly Want[],
	watched: ReadonlySet<string>,
	now: number,
	signal?: AbortSignal,
): Promise<Looked[]> {
	const nothing = (trouble: Trouble) => wants.map((): Looked => ({ happened: [], trouble }));
	try {
		const { data, errors } = await gh.graphql(wants[0]!.host, queryOf(wants), signal);
		if (data.repository == null) {
			const why = errors[0];
			return nothing({ kind: why?.type === "NOT_FOUND" ? "gone" : "failed", detail: plain(why?.message ?? "") });
		}
		// Parts GitHub kept back, such as checks that the sign-in may not read: what came counts, and the rest is said.
		const partly: Trouble | null = errors[0] ? { kind: "failed", detail: plain(errors[0].message ?? "") } : null;
		return answersOf(wants, data, watched, now).map((one) => ({ ...one, trouble: one.trouble ?? partly }));
	} catch (error) {
		if (!(error instanceof GhError)) throw error;
		return nothing(troubleOf(error));
	}
}

export function troubleOf({ problem: { detail, kind } }: GhError): Trouble {
	if (kind === "no-gh") return { kind: "noGh", detail: "" };
	if (kind === "signed-out") return { kind: "signedOut", detail: "" };
	if (/could not resolve to a repository/i.test(detail)) return { kind: "gone", detail: "" };
	return { kind: /rate limit/i.test(detail) ? "limited" : "failed", detail: plain(detail) };
}
