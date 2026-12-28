// What this plugin asks GitHub, and its answers in the contract's words. Answers are another service's: every field is
// read as possibly missing.

import type { Check, Problem, PullDetail, PullFile, PullRef, PullSummary, Said } from "./contract.ts";
import { FILES_PAGE } from "./contract.ts";
import { type Gh, GhError } from "./gh.ts";
import { type Checkout, keyOf } from "./refs.ts";

const SUMMARY = `number title url state isDraft mergeable reviewDecision additions deletions changedFiles headRefName
baseRefName updatedAt asked: reviewRequests(first: 1) { totalCount }
lastReviews: latestReviews(first: 20) { nodes { state } } headRepositoryOwner { login } repository { name owner { login } }
commits(last: 1) { totalCount nodes { commit { statusCheckRollup { state } } } }`;

/** How many lookups one request holds. */
const BATCH = 20;

/** A lookup's answer: a pull request, none, or why GitHub did not say. */
export type Found = { readonly pull?: PullSummary | undefined; readonly problem?: Problem };

/** The pull request each of `wanted` names, by place. All of one host. */
export async function findPulls(
	gh: Gh,
	host: string,
	wanted: readonly Checkout[],
	signal?: AbortSignal,
): Promise<Found[]> {
	const batches: Checkout[][] = [];
	for (let at = 0; at < wanted.length; at += BATCH) batches.push(wanted.slice(at, at + BATCH));
	const answers = await Promise.all(
		batches.map(async (batch) => {
			const { data, errors } = await gh.graphql(
				host,
				`{ ${batch.map((each, at) => `p${at}: ${lookup(each)}`).join("\n")} }`,
				signal,
			);
			return batch.map((each, at): Found => {
				const found = data[`p${at}`] as Raw | null | undefined;
				const raw = each.kind === "pull" ? found?.pullRequest : branchPull(each, found);
				if (raw != null) return { pull: summaryOf(host, raw) };
				// The repository or the pull request itself was refused (gone, private, an organization's sign-on): deeper
				// refusals are of parts, such as the checks.
				const refused = errors.find(({ path }) => path?.[0] === `p${at}` && path.length <= 2);
				return refused === undefined
					? {}
					: { problem: { kind: "failed", detail: refused.message ?? "GitHub refused it" } };
			});
		}),
	);
	return answers.flat();
}

function lookup(each: Checkout): string {
	const { owner, repo } = each.kind === "pull" ? each.ref : each.repo;
	const repository = `repository(owner: ${text(owner)}, name: ${text(repo)})`;
	if (each.kind === "pull") return `${repository} { pullRequest(number: ${each.ref.number}) { ${SUMMARY} } }`;
	const newest = "orderBy: { field: UPDATED_AT, direction: DESC }";
	// By name also finds a merged one whose branch is deleted; by the branch, one a fork opened elsewhere.
	return `${repository} { defaultBranchRef { name }
		pullRequests(headRefName: ${text(each.branch)}, first: 10, ${newest}) { nodes { ${SUMMARY} } }
		ref(qualifiedName: ${text(`refs/heads/${each.branch}`)}) {
			associatedPullRequests(first: 5, ${newest}) { nodes { ${SUMMARY} } } } }`;
}

/** A GraphQL string: JSON's escapes are GraphQL's. */
export function text(value: string): string {
	return JSON.stringify(value);
}

/** The branch's open pull request, else its newest; none for the default branch, which pull requests go into. */
function branchPull(at: Extract<Checkout, { kind: "branch" }>, found: Raw | null | undefined): Raw | undefined {
	if (found == null || found.defaultBranchRef?.name === at.branch) return undefined;
	const named = nodes(found.pullRequests).filter(
		// Another fork's branch of the same name is no pull request of this one.
		(each) => each.headRepositoryOwner?.login?.toLowerCase() === at.repo.owner.toLowerCase(),
	);
	const all = [...nodes(found.ref?.associatedPullRequests), ...named].sort((a, b) =>
		String(b.updatedAt).localeCompare(String(a.updatedAt)),
	);
	return all.find((each) => each.state === "OPEN") ?? all[0];
}

const DETAIL = `${SUMMARY} repository { isPrivate } headRefOid body createdAt author { login } labels(first: 20) { nodes { name } }
checks: commits(last: 1) { nodes { commit { statusCheckRollup { contexts(first: 100) { nodes { __typename
	... on CheckRun { name status conclusion detailsUrl checkSuite { workflowRun { workflow { name } } } }
	... on StatusContext { context state targetUrl } } } } } } }
reviewRequests(first: 20) { nodes { requestedReviewer { ... on User { login } ... on Bot { login } ... on Team { name } } } }
latestReviews(first: 20) { nodes { state author { login } } }
comments(last: 50) { totalCount nodes { author { login } body createdAt url } }
reviews(last: 50) { totalCount nodes { state author { login } body submittedAt url } }
reviewThreads(last: 50) { totalCount nodes { isResolved isOutdated path line
	comments(first: 30) { nodes { author { login } body createdAt url } } } }`;

/** One pull request whole, but for its files. */
export async function readPull(gh: Gh, ref: PullRef, signal?: AbortSignal): Promise<PullDetail | undefined> {
	const { data, errors } = await gh.graphql(
		ref.host,
		`{ repository(owner: ${text(ref.owner)}, name: ${text(ref.repo)}) { pullRequest(number: ${ref.number}) { ${DETAIL} } } }`,
		signal,
	);
	const raw = (data.repository as Raw | null)?.pullRequest;
	if (raw != null) return detailOf(ref.host, raw);
	const said = errors[0]?.message;
	if (said !== undefined) throw new GhError({ kind: "failed", detail: said });
	return undefined;
}

/** Page `page` of a pull request's files. */
export async function readFiles(gh: Gh, ref: PullRef, page: number, signal?: AbortSignal): Promise<PullFile[]> {
	const { owner, repo, number } = ref;
	const path = `repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pulls/${number}/files`;
	const answer = await gh.rest(ref.host, `${path}?per_page=${FILES_PAGE}&page=${page}`, signal);
	return (Array.isArray(answer) ? (answer as Raw[]) : []).map((file) => ({
		path: String(file.filename),
		status: String(file.status),
		additions: Number(file.additions ?? 0),
		deletions: Number(file.deletions ?? 0),
		...(file.previous_filename === undefined ? {} : { previous: String(file.previous_filename) }),
		...(file.patch === undefined ? {} : { patch: String(file.patch) }),
	}));
}

export function summaryOf(host: string, raw: Raw): PullSummary {
	return {
		ref: { host, owner: raw.repository.owner.login, repo: raw.repository.name, number: raw.number },
		url: raw.url,
		title: raw.title,
		state: raw.state === "MERGED" ? "merged" : raw.state === "CLOSED" ? "closed" : raw.isDraft ? "draft" : "open",
		checks: CHECKS[nodes(raw.commits)[0]?.commit?.statusCheckRollup?.state as string] ?? "none",
		review: REVIEWS[raw.reviewDecision as string] ?? reviewAsked(raw),
		conflicts: raw.mergeable === "CONFLICTING",
		head: raw.headRefName,
		base: raw.baseRefName,
		additions: raw.additions ?? 0,
		deletions: raw.deletions ?? 0,
		files: raw.changedFiles ?? 0,
	};
}

const CHECKS: Readonly<Record<string, PullSummary["checks"]>> = {
	SUCCESS: "passing",
	FAILURE: "failing",
	ERROR: "failing",
	PENDING: "pending",
	EXPECTED: "pending",
};

const REVIEWS: Readonly<Record<string, PullSummary["review"]>> = {
	APPROVED: "approved",
	CHANGES_REQUESTED: "changes",
	REVIEW_REQUIRED: "required",
};

/** Where a branch needs no review GitHub decides nothing: the reviews given and asked for say it. */
function reviewAsked(raw: Raw): PullSummary["review"] {
	const given = nodes(raw.lastReviews).map(({ state }) => state);
	if (given.includes("CHANGES_REQUESTED")) return "changes";
	if ((raw.asked?.totalCount ?? 0) > 0) return "required";
	return given.includes("APPROVED") ? "approved" : "none";
}

const OUTCOMES: Readonly<Record<string, NonNullable<Said["outcome"]>>> = {
	APPROVED: "approved",
	CHANGES_REQUESTED: "changes",
	DISMISSED: "dismissed",
};

/** Who wrote something: an account that is gone is GitHub's `ghost`. */
const by = (raw: Raw): string => raw.author?.login ?? "ghost";

export function detailOf(host: string, raw: Raw): PullDetail {
	const remark = (each: Raw) => ({ author: by(each), at: each.createdAt, body: each.body ?? "", url: each.url ?? "" });
	const comments = nodes(raw.comments).map((each): Said => ({ kind: "comment", ...remark(each), replies: [] }));
	const reviews = nodes(raw.reviews)
		// A review without words or outcome only carries its threads, which stand by themselves; a pending one is unsent.
		.filter((each) => each.submittedAt && (each.body || OUTCOMES[each.state] !== undefined))
		.map(
			(each): Said => ({
				kind: "review",
				...remark({ ...each, createdAt: each.submittedAt }),
				outcome: OUTCOMES[each.state] ?? "commented",
				replies: [],
			}),
		);
	const threads = nodes(raw.reviewThreads).flatMap((each): Said[] => {
		const [first, ...replies] = nodes(each.comments);
		if (first === undefined) return [];
		return [
			{
				kind: "thread",
				...remark(first),
				path: each.path,
				...(each.line == null ? {} : { line: each.line }),
				resolved: each.isResolved === true,
				outdated: each.isOutdated === true,
				replies: replies.map(remark),
			},
		];
	});
	const beyond = (list: Raw | null | undefined) => Math.max(0, (list?.totalCount ?? 0) - nodes(list).length);
	const waiting = nodes(raw.reviewRequests).flatMap(({ requestedReviewer: who }) => {
		const name = who?.login ?? who?.name;
		return name === undefined ? [] : [{ name: String(name), state: "waiting" as const }];
	});
	const reviewed = nodes(raw.latestReviews)
		.filter((each) => !waiting.some(({ name }) => name === by(each)))
		.map((each) => ({ name: by(each), state: OUTCOMES[each.state] ?? ("commented" as const) }));
	return {
		...summaryOf(host, raw),
		author: by(raw),
		createdAt: raw.createdAt,
		body: raw.body ?? "",
		commits: raw.commits?.totalCount ?? 0,
		...(raw.headRefOid == null ? {} : { sha: String(raw.headRefOid) }),
		...(typeof raw.repository.isPrivate === "boolean" ? { public: !raw.repository.isPrivate } : {}),
		labels: nodes(raw.labels).map((each) => String(each.name)),
		allChecks: nodes(nodes(raw.checks)[0]?.commit?.statusCheckRollup?.contexts).map(checkOf),
		reviewers: [...waiting, ...reviewed],
		said: [...comments, ...reviews, ...threads].sort((a, b) => a.at.localeCompare(b.at)),
		saidBefore: beyond(raw.comments) + beyond(raw.reviews) + beyond(raw.reviewThreads),
	};
}

export function checkOf(raw: Raw): Check {
	if (raw.__typename === "StatusContext") {
		const state = CHECKS[raw.state];
		return {
			name: raw.context,
			group: "",
			state: state === undefined || state === "none" ? "pending" : state,
			url: raw.targetUrl ?? "",
		};
	}
	return {
		name: raw.name,
		group: raw.checkSuite?.workflowRun?.workflow?.name ?? "",
		state: raw.status === "COMPLETED" ? (CONCLUSIONS[raw.conclusion] ?? "failing") : "pending",
		url: raw.detailsUrl ?? "",
	};
}

/** A run's conclusions that are no failure. */
const CONCLUSIONS: Readonly<Record<string, Check["state"]>> = {
	SUCCESS: "passing",
	NEUTRAL: "skipped",
	SKIPPED: "skipped",
	STALE: "skipped",
};

export function nodes(list: Raw | null | undefined): Raw[] {
	return ((list?.nodes ?? []) as (Raw | null)[]).filter((each): each is Raw => each != null);
}

/** Drops the pull requests named twice, the first kept. */
export function once<T extends { readonly pull: PullSummary }>(pulls: readonly T[]): T[] {
	const seen = new Set<string>();
	return pulls.filter(({ pull }) => {
		const key = keyOf(pull.ref);
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

/** GitHub's JSON: no schema here says its shape. */
// biome-ignore lint/suspicious/noExplicitAny: another service's answer, each field read with a fallback
export type Raw = Record<string, any>;
