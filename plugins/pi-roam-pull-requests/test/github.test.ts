// The plugin's rules without a network: which repository and pull request a folder means, what a tool call opened, and
// GitHub's answers in the plugin's words.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { Gh } from "../gh.ts";
import { findPulls, readPull } from "../github.ts";
import { madeBy } from "../made.ts";
import { readPatch } from "../patch.ts";
import { checkoutOf, pullsIn, repoOf } from "../refs.ts";
import { pullRoute } from "../route.ts";

const shop = { host: "github.com", owner: "acme", repo: "shop" };

it("reads a repository from every form of a remote's address", () => {
	for (const remote of [
		"https://github.com/acme/shop.git",
		"https://token@github.com/acme/shop",
		"git@github.com:acme/shop.git",
		"ssh://git@ssh.github.com:443/acme/shop.git",
		"git@github-work:acme/shop.git",
	])
		assert.deepEqual(repoOf(remote), shop, remote);
	assert.deepEqual(repoOf("git@git.acme.dev:acme/shop.git"), { ...shop, host: "git.acme.dev" });
	assert.equal(repoOf("/srv/shop.git"), undefined);
});

it("takes the remote a branch follows, else origin; a checked out pull request is itself", () => {
	const remotes = "remote.up.url git@github.com:acme/shop.git\nremote.origin.url git@github.com:me/shop.git\n";
	assert.deepEqual(checkoutOf("fix", `${remotes}branch.fix.remote up`), { kind: "branch", repo: shop, branch: "fix" });
	assert.deepEqual(checkoutOf("fix", remotes), { kind: "branch", repo: { ...shop, owner: "me" }, branch: "fix" });
	assert.deepEqual(checkoutOf("fix", `${remotes}branch.fix.remote up\nbranch.fix.merge refs/pull/7/head`), {
		kind: "pull",
		ref: { ...shop, number: 7 },
	});
	assert.equal(checkoutOf("fix", ""), undefined);
});

it("links only what a call opened, not every address it printed", () => {
	const url = "https://github.com/acme/shop/pull/12";
	const output = [{ type: "text", text: `Creating pull request for fix into main in acme/shop\n\n${url}\n` }];
	const ref = { ...shop, number: 12 };
	assert.deepEqual(
		madeBy({ name: "bash", arguments: { command: "git push && gh pr create --fill" } }, { output }),
		ref,
	);
	assert.deepEqual(madeBy({ name: "mcp__github__create_pull_request", arguments: {} }, { output }), ref);
	assert.equal(madeBy({ name: "bash", arguments: { command: "gh pr view 12" } }, { output }), undefined);
	assert.deepEqual(pullsIn(`see ${url}/files.`), [ref]);
});

const raw = (number: number, more: object) => ({
	number,
	title: `Pull ${number}`,
	url: `https://github.com/acme/shop/pull/${number}`,
	state: "OPEN",
	updatedAt: `2026-01-0${number}T00:00:00Z`,
	headRefName: "fix",
	baseRefName: "main",
	headRepositoryOwner: { login: "acme" },
	repository: { name: "shop", owner: { login: "acme" } },
	...more,
});
const answering = (data: Record<string, unknown>): Gh => ({
	graphql: async () => data,
	rest: async () => [],
});
const branch = (name: string) => ({ kind: "branch" as const, repo: shop, branch: name });

it("picks a branch's open pull request over a newer closed one, never a fork's or the default branch's", async () => {
	const gh = answering({
		p0: {
			defaultBranchRef: { name: "main" },
			pullRequests: {
				nodes: [raw(4, { headRepositoryOwner: { login: "stranger" } }), raw(3, { state: "CLOSED" }), raw(2, {})],
			},
			ref: null,
		},
		p1: { defaultBranchRef: { name: "main" }, pullRequests: { nodes: [raw(5, {})] } },
		// A repository that is gone.
		p2: null,
	});
	const found = await findPulls(gh, "github.com", [branch("fix"), branch("main"), branch("gone")]);
	assert.deepEqual(
		found.map((pull) => pull?.ref.number),
		[2, undefined, undefined],
	);
});

it("reads a pull request's checks, reviews and conversation in order", async () => {
	const said = (login: string, at: string, more = {}) => ({
		author: { login },
		body: "Hi",
		createdAt: at,
		url: "",
		...more,
	});
	const pull = raw(2, {
		mergeable: "CONFLICTING",
		reviewDecision: "CHANGES_REQUESTED",
		body: "Why",
		author: null,
		createdAt: "2026-01-01T00:00:00Z",
		commits: { totalCount: 3, nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }] },
		checks: {
			nodes: [
				{
					commit: {
						statusCheckRollup: {
							contexts: {
								nodes: [
									{ __typename: "CheckRun", name: "test", status: "COMPLETED", conclusion: "TIMED_OUT" },
									{ __typename: "CheckRun", name: "lint", status: "IN_PROGRESS", conclusion: null },
									{ __typename: "CheckRun", name: "docs", status: "COMPLETED", conclusion: "SKIPPED" },
									{ __typename: "StatusContext", context: "deploy", state: "SUCCESS" },
								],
							},
						},
					},
				},
			],
		},
		comments: { totalCount: 9, nodes: [said("ann", "2026-01-03T00:00:00Z")] },
		reviews: {
			totalCount: 2,
			nodes: [
				{ ...said("bob", ""), state: "CHANGES_REQUESTED", submittedAt: "2026-01-02T00:00:00Z" },
				{ ...said("bob", ""), body: "", state: "COMMENTED", submittedAt: "2026-01-02T00:00:00Z" },
			],
		},
		reviewThreads: {
			totalCount: 1,
			nodes: [
				{
					path: "cart.ts",
					line: null,
					isResolved: true,
					comments: { nodes: [said("bob", "2026-01-01T00:00:00Z"), said("ann", "2026-01-04T00:00:00Z")] },
				},
			],
		},
	});
	const detail = await readPull(answering({ repository: { pullRequest: pull } }), { ...shop, number: 2 });
	assert.ok(detail);
	assert.deepEqual(
		[detail.author, detail.checks, detail.review, detail.conflicts, detail.commits],
		["ghost", "failing", "changes", true, 3],
	);
	assert.deepEqual(
		detail.allChecks.map(({ state }) => state),
		["failing", "pending", "skipped", "passing"],
	);
	assert.deepEqual(
		detail.said.map(({ kind, author }) => `${kind} ${author}`),
		["thread bob", "review bob", "comment ann"],
	);
	assert.equal(detail.said[0]?.replies.length, 1);
	assert.equal(detail.saidBefore, 8);
});

it("numbers a patch's lines on both sides", () => {
	const { rows, before, now } = readPatch("@@ -3,2 +3,3 @@ f()\n a\n-b\n+c\n+d\n\\ No newline at end of file");
	assert.deepEqual(rows, [
		{ kind: "hunk", text: "@@ -3,2 +3,3 @@ f()" },
		{ kind: "same", text: "a", old: 3, new: 3, at: 0 },
		{ kind: "remove", text: "b", old: 4, at: 0 },
		{ kind: "add", text: "c", new: 4, at: 1 },
		{ kind: "add", text: "d", new: 5, at: 2 },
	]);
	assert.deepEqual([before, now], [["b"], ["a", "c", "d"]]);
});

it("keeps a pull request in the tab's address, and refuses what is none", () => {
	const ref = { ...shop, number: 12 };
	assert.deepEqual(pullRoute.parse(pullRoute.format(ref))?.value, ref);
	assert.deepEqual(pullRoute.parse([]), { value: undefined, inner: [] });
	assert.equal(pullRoute.parse(["github.com", "acme", "shop", "twelve"]), undefined);
});
