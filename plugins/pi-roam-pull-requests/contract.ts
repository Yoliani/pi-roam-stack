// What the page and a session's worker ask this plugin's server. GitHub is read with the owner's own `gh`, so only the
// owner reads; a session's worker may only link a pull request to its own session.

import {
	arr,
	bool,
	int,
	method,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { LocationInput } from "@earendil-works/pi-roam/v1/harness";
import { pullsPlugin } from "./plugin.ts";

/** A pull request by its address: `https://<host>/<owner>/<repo>/pull/<number>`. */
export const PullRef = obj({
	host: str({ min: 1, max: 253 }),
	owner: str({ min: 1, max: 100 }),
	repo: str({ min: 1, max: 100 }),
	number: int({ min: 1 }),
});
export type PullRef = Static<typeof PullRef>;

export const PullState = oneOf("open", "draft", "merged", "closed");
export type PullState = Static<typeof PullState>;

/** How the checks of a pull request's newest commit stand together; `none`: it has none. */
export const ChecksState = oneOf("none", "pending", "passing", "failing");
export type ChecksState = Static<typeof ChecksState>;

export const ReviewState = oneOf("none", "required", "approved", "changes");
export type ReviewState = Static<typeof ReviewState>;

const SUMMARY = {
	ref: PullRef,
	url: str(),
	title: str(),
	state: PullState,
	checks: ChecksState,
	review: ReviewState,
	conflicts: bool(),
	head: str(),
	base: str(),
	additions: int({ min: 0 }),
	deletions: int({ min: 0 }),
	files: int({ min: 0 }),
};

export const PullSummary = obj(SUMMARY);
export type PullSummary = Static<typeof PullSummary>;

/** Why GitHub was not read: no `gh` on this Pi's machine, not signed in to it, or its own words (`detail`). */
export const Problem = obj({ kind: oneOf("no-gh", "signed-out", "failed"), detail: str() });
export type Problem = Static<typeof Problem>;

/**
 * A session and the folder it works in. `worked`: its agent works there now or just did, so the branch's open pull
 * request is the session's and is kept; a session at rest may share the folder with others.
 */
export const Place = obj({ session: SessionId, at: opt(LocationInput), worked: opt(bool()) });
export type Place = Static<typeof Place>;

/**
 * A session's pull requests, the one worked on first (`inOrder`). `linked`: kept for the session, so it can be taken
 * off; its branch's own shows as long as the branch is checked out. `watched`: news on it wakes the session's agent.
 */
export const SessionPulls = obj({
	session: SessionId,
	pulls: arr(obj({ pull: PullSummary, linked: bool(), watched: bool() })),
	problem: opt(Problem),
});
export type SessionPulls = Static<typeof SessionPulls>;

export const Check = obj({
	name: str(),
	group: str(),
	state: oneOf("pending", "passing", "failing", "skipped"),
	url: str(),
});
export type Check = Static<typeof Check>;

const Remark = obj({ author: str(), at: str(), body: str(), url: str() });

/** Something said on the pull request: a comment, a review, or a thread on a line with its replies. */
export const Said = obj({
	kind: oneOf("comment", "review", "thread"),
	author: str(),
	at: str(),
	body: str(),
	url: str(),
	/** A review's outcome. */
	outcome: opt(oneOf("approved", "changes", "commented", "dismissed")),
	/** A thread's place. */
	path: opt(str()),
	line: opt(int()),
	resolved: opt(bool()),
	outdated: opt(bool()),
	replies: arr(Remark),
});
export type Said = Static<typeof Said>;

export const PullDetail = obj({
	...SUMMARY,
	author: str(),
	createdAt: str(),
	body: str(),
	commits: int({ min: 0 }),
	/** Its newest commit: another one has other files. */
	sha: opt(str()),
	/** Everyone may read its repository; not there while GitHub didn't say. */
	public: opt(bool()),
	labels: arr(str()),
	allChecks: arr(Check),
	reviewers: arr(obj({ name: str(), state: oneOf("waiting", "approved", "changes", "commented", "dismissed") })),
	/** What was said, oldest first. */
	said: arr(Said),
	/** Older remarks GitHub has beyond the ones read. */
	saidBefore: int({ min: 0 }),
});
export type PullDetail = Static<typeof PullDetail>;

export const PullFile = obj({
	path: str(),
	previous: opt(str()),
	status: str(),
	additions: int({ min: 0 }),
	deletions: int({ min: 0 }),
	/** Its hunks; none for a binary file and for one too large for GitHub to say. */
	patch: opt(str()),
});
export type PullFile = Static<typeof PullFile>;

/** How many of a pull request's files a page holds. */
export const FILES_PAGE = 100;

/** Pull requests as the owner's `gh` reads them. Owner only. */
export const Pulls = pullsPlugin.remote("pulls", {
	version: 4,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		/** The pull requests of sessions; `fresh` skips what was read in the last minute. */
		of: method(obj({ places: arr(Place, { max: 200 }), fresh: bool() }), arr(SessionPulls)),
		detail: method(obj({ ref: PullRef }), PullDetail),
		files: method(obj({ ref: PullRef, page: int({ min: 1, max: 30 }) }), arr(PullFile)),
		/** Links one GitHub has; refused, with why, for an address that is none. */
		link: method(obj({ session: SessionId, ref: PullRef })),
		unlink: method(obj({ session: SessionId, ref: PullRef })),
		/** From now on (`on`) failed checks and review feedback wake the session's agent; it stays the session's then. */
		watch: method(obj({ session: SessionId, ref: PullRef, on: bool() })),
	},
});

/** The way a session's own worker links the pull requests its agents make. */
export const PullsMade = pullsPlugin.remote("pulls-made", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: { made: method(obj({ ref: PullRef })) },
});
