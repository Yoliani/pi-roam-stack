// Pull requests and repositories by their addresses: pure text, shared by the server, the worker and the page.

import type { PullRef } from "./contract.ts";

const PULL_URL = /https:\/\/([a-z0-9.-]+)\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/gi;

/** Every pull request `text` names by its address, in order. */
export function pullsIn(text: string): PullRef[] {
	return [...text.matchAll(PULL_URL)].map(([, host, owner, repo, number]) => ({
		host: host!.toLowerCase(),
		owner: owner!,
		repo: repo!,
		number: Number(number),
	}));
}

export function urlOf({ host, owner, repo, number }: PullRef): string {
	return `https://${host}/${owner}/${repo}/pull/${number}`;
}

/** The pull request in DiffsHub; none unless everyone may read it on github.com: for others DiffsHub asks for a token. */
export function diffsHubOf(ref: PullRef, isPublic: boolean | undefined): string | undefined {
	return isPublic === true && ref.host === "github.com" ? urlOf({ ...ref, host: "diffshub.com" }) : undefined;
}

/** One text per pull request, whatever the case its address was written in. */
export function keyOf(ref: PullRef): string {
	return urlOf(ref).toLowerCase();
}

export type Repo = { readonly host: string; readonly owner: string; readonly repo: string };

/** The repository a git remote's address names; `undefined` for a local path and other forms. */
export function repoOf(remote: string): Repo | undefined {
	const found =
		/^(?:https?|ssh|git):\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(remote) ??
		/^(?:[^@/]+@)?([^/:]+):([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(remote);
	if (found === null) return undefined;
	const [, host, owner, repo] = found;
	return { host: hostOf(host!.toLowerCase()), owner: owner!, repo: repo! };
}

/** An SSH alias for a second GitHub account (`github-work`, `github.com-work`) is GitHub. */
function hostOf(host: string): string {
	return host === "ssh.github.com" || /^github(\.com)?-/.test(host) ? "github.com" : host;
}

/** What a repository's configuration (`git config --get-regexp`) and its branch say about its pull request. */
export type Checkout =
	| { readonly kind: "branch"; readonly repo: Repo; readonly branch: string }
	/** `gh pr checkout` of a fork's: the branch follows the pull request itself. */
	| { readonly kind: "pull"; readonly ref: PullRef };

/** Reads the checkout on `branch` from `config`, lines of `<key> <value>`. */
export function checkoutOf(branch: string, config: string): Checkout | undefined {
	const values = new Map<string, string>();
	for (const line of config.split("\n")) {
		const space = line.indexOf(" ");
		if (space > 0) values.set(line.slice(0, space), line.slice(space + 1).trim());
	}
	const remotes = [...values].flatMap(([key, value]) => {
		const name = /^remote\.(.+)\.url$/.exec(key)?.[1];
		return name === undefined ? [] : [{ name, repo: repoOf(value) }];
	});
	const followed = values.get(`branch.${branch}.remote`);
	const own = remotes.find(({ name }) => name === followed)?.repo ?? (followed && repoOf(followed)) ?? undefined;
	const repo = own || (remotes.find(({ name }) => name === "origin") ?? remotes[0])?.repo;
	if (repo === undefined) return undefined;
	const number = /^refs\/pull\/(\d+)\/head$/.exec(values.get(`branch.${branch}.merge`) ?? "")?.[1];
	return number === undefined
		? { kind: "branch", repo, branch }
		: { kind: "pull", ref: { ...repo, number: Number(number) } };
}
