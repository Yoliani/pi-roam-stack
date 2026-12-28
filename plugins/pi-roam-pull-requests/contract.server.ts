// What this plugin tells other plugins' server code of GitHub, by the owner's own `gh`. They declare it again by its name
// (`edgardo.pulls.github`, version 1), as this plugin does with theirs, so each works without the other. It checks no
// caller: who may have GitHub read with the owner's account is for the one who asks to know.

import { arr, bool, EpochMs, int, method, nul, obj, oneOf, type Static, str, union } from "@earendil-works/pi-roam/v1";
import { pullsPlugin } from "./plugin.ts";

/**
 * Something to listen for in one repository. `checks`: failed checks on its default branch and its open pull requests,
 * or on `branch` alone; `review`: a review asked of the account `gh` is signed in with.
 */
export const Want = obj({ host: str(), owner: str(), repo: str(), event: oneOf("checks", "review"), branch: str() });
export type Want = Static<typeof Want>;

/** One failed check, or one review asked for. Titles, branches, checks and people are named by others. */
export const Happened = obj({
	/** GitHub's own: the same one is never another event. */
	id: str(),
	event: oneOf("checks", "review"),
	at: EpochMs,
	/** Whether it may be told now: a failed check waits a while for those still running, so that they come as one. */
	ready: bool(),
	/** Whether this plugin's Watch tells it to a session: nobody else should. */
	watched: bool(),
	/** The check that failed; `""` for a review. */
	name: str(),
	/** The pull request's number and title; `0` and `""` on a branch without one. */
	number: int(),
	title: str(),
	branch: str(),
	/** Who asked for the review. */
	by: str(),
	url: str(),
});
export type Happened = Static<typeof Happened>;

/** Why GitHub could not be read. */
export const Trouble = obj({
	kind: oneOf("noGh", "signedOut", "limited", "gone", "noBranch", "failed"),
	detail: str(),
});
export type Trouble = Static<typeof Trouble>;

/** All that is there now of what was wanted, told before or not. */
export const Looked = obj({ happened: arr(Happened), trouble: union([Trouble, nul()]) });
export type Looked = Static<typeof Looked>;

export const GitHubNow = pullsPlugin.local("github", {
	version: 1,
	params: {},
	members: {
		/** Reads it once, now. */
		look: method(Want, Looked),
	},
});
