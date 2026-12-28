// What a page case sets up in the test's process: what the stand-in `gh` says of acme/shop, and a session with pull
// requests linked to it.
import { rename, writeFile } from "node:fs/promises";
import type { PluginName } from "@earendil-works/pi-roam/v1";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import { LinksStore } from "../store.ts";

/** An open pull request; `passing`: its check, `CI / test`, went well and it waits for review. */
export type Told = {
	readonly number: number;
	readonly title: string;
	readonly passing?: boolean;
	readonly sha?: string;
	readonly file?: string;
	/** Its changed files with their patches, in place of `file`. */
	readonly patches?: Readonly<Record<string, string>>;
	readonly state?: "OPEN" | "MERGED";
	/** Whether its repository is private; left out, GitHub doesn't say. */
	readonly isPrivate?: boolean;
};

/** From now on GitHub has these pull requests. */
export async function github(pulls: readonly Told[]): Promise<void> {
	const at = process.env.FAKE_GH;
	if (at === undefined) throw new Error("no stand-in gh: name test/fake-gh.ts in the test's head");
	// Whole at once: a `gh` may read it just now.
	await writeFile(`${at}.new`, JSON.stringify(Object.fromEntries(pulls.map((pull) => [pull.number, answerOf(pull)]))));
	await rename(`${at}.new`, at);
}

function answerOf({
	number,
	title,
	passing = false,
	sha = "a",
	file = "src/a.ts",
	state = "OPEN",
	isPrivate,
	patches,
}: Told) {
	const check = {
		__typename: "CheckRun",
		name: "test",
		status: "COMPLETED",
		conclusion: passing ? "SUCCESS" : "FAILURE",
		checkSuite: { workflowRun: { workflow: { name: "CI" } } },
	};
	const files =
		patches === undefined
			? [{ filename: file, status: "added", additions: 1, deletions: 0 }]
			: Object.entries(patches).map(([filename, patch]) => ({
					filename,
					status: "modified",
					additions: patch.split("\n+").length - 1,
					deletions: patch.split("\n-").length - 1,
					patch,
				}));
	const rollup = (more: object) => ({ nodes: [{ commit: { statusCheckRollup: more } }] });
	return {
		number,
		title,
		url: `https://github.com/acme/shop/pull/${number}`,
		state,
		mergeable: "MERGEABLE",
		reviewDecision: passing ? "REVIEW_REQUIRED" : null,
		additions: 1,
		deletions: 0,
		changedFiles: files.length,
		headRefName: "faster-cart",
		baseRefName: "main",
		headRefOid: sha,
		createdAt: "2026-01-01T00:00:00Z",
		author: { login: "ana" },
		repository: { name: "shop", owner: { login: "acme" }, isPrivate },
		commits: { totalCount: 1, ...rollup({ state: passing ? "SUCCESS" : "FAILURE" }) },
		checks: rollup({ contexts: { nodes: [check] } }),
		files,
	};
}

const refOf = (number: number) => ({ host: "github.com", owner: "acme", repo: "shop", number });

/** Makes a session in `team` that works in no folder: `linked` to it, and `kept` from a branch it had. */
export async function sessionWith(
	team: WorkspaceId,
	{ linked = [], kept = [] }: { readonly linked?: readonly number[]; readonly kept?: readonly number[] },
): Promise<SessionId> {
	const by = { kind: "plugin", plugin: "pi.testing" as PluginName } as const;
	return caseServer().host.root(async (ctx) => {
		const made = { workspace: team, name: "Cart", input: {}, by };
		const session = sessionOf(
			(await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace,
		);
		const links = await ctx.get(LinksStore, {});
		for (const number of linked) await links.link({ session, ref: refOf(number) }, ctx);
		for (const number of kept) await links.keep({ session, ref: refOf(number) }, ctx);
		return session;
	}, context);
}

/** Takes one off the session, as another page's × does. */
export async function unlink(session: SessionId, number: number): Promise<void> {
	await caseServer().host.root(
		async (ctx) => (await ctx.get(LinksStore, {})).unlink({ session, ref: refOf(number) }, ctx),
		context,
	);
}
