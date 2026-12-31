// The rules of the crew's message board, as data: its numbers, which post wakes the captain, when two claims meet, what a
// session gets next, and what is hidden in a text. No server, no worker.
//
// The kinds, the order a session gets posts in and the overlap rule follow herd by Karavil (MIT License, in LICENSE-herd).

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ClaimedFile, Post, PostKind, ReadTo } from "./contract.ts";
import { KEY_START } from "./proof.ts";

/** How long a post counts and is news, in ms. */
export const DAY = 24 * 3_600_000;

/** All the board's numbers. They are guesses: nobody has measured them yet. */
export const BOARD = {
	/** Posts of a whole crew within `DAY`, for a new captain. */
	cap: 100,
	/** Posts of one session within `DAY`. */
	session: 25,
	/** Warnings that still pass once either is reached: of the crew, and of one session. */
	extra: 20,
	extraSession: 5,
	/** The newest posts that are kept. */
	kept: 1_000,
	/** What one delivery carries at most; one post alone always goes. */
	once: { posts: 12, characters: 4_000 },
	/** How long posts wait before they wake the captain, in ms: until none came for `quiet`, at most `most`. */
	wake: { quiet: 20_000, most: 60_000 },
} as const;

/**
 * Whether a post wakes the captain. A warning always does; a patch or a question unless it is only to sessions at work,
 * which get it by themselves. `to`: whom it is to, nobody for all; `atWork`: who of the crew works and reads the board.
 */
export function wakesCaptain(kind: PostKind, to: readonly SessionId[], atWork: ReadonlySet<SessionId>): boolean {
	if (kind === "warning") return true;
	if (kind !== "patch" && kind !== "question") return false;
	return to.length === 0 || to.some((session) => !atWork.has(session));
}

/** A path as it is compared: of a pattern the folder it starts in, without `.` and `..`; `.`: all of it. */
export function areaOf(path: string): string {
	const parts: string[] = [];
	for (const part of path.split("/")) {
		if (/[*?[{]/.test(part)) break;
		if (part === "" || part === ".") continue;
		if (part === ".." && parts.length > 0 && parts.at(-1) !== "..") parts.pop();
		else if (part !== ".." || !path.startsWith("/")) parts.push(part);
	}
	const area = parts.join("/");
	return path.startsWith("/") ? `/${area}` : area === "" ? "." : area;
}

/** Whether two areas of one repository, or of one disk, can hold the same file. It may say so once too often. */
export function meets(one: string, other: string): boolean {
	const [a, b] = [one, other].map((path) => path.normalize("NFC").toLowerCase()) as [string, string];
	const holds = (folder: string, path: string) =>
		folder === "." || folder === path || path.startsWith(folder.endsWith("/") ? folder : `${folder}/`);
	return holds(a, b) || holds(b, a);
}

/** The paths of `mine` that meet one of `theirs`, as `theirs` shows them. */
export const overlapsOf = (mine: readonly ClaimedFile[], theirs: readonly ClaimedFile[]): string[] =>
	theirs
		.filter((their) =>
			mine.some((own) => own.at.some((a) => their.at.some((b) => a.key === b.key && meets(a.path, b.path)))),
		)
		.map(({ shown }) => shown);

/** A post as it counts: `extra`: a warning past a limit. */
export type Counted = {
	readonly session: SessionId | "";
	readonly kind: PostKind;
	readonly at: number;
	readonly extra: boolean;
};

/**
 * Whether session `session` may post a `kind` now, after `posts`, on a board that takes `cap` in a `DAY`: `extra`, only
 * as a warning past a limit; `full`: it is the last one, and nobody was told so within a `DAY`. Or which limit holds it
 * back.
 */
export function admits(
	posts: readonly Counted[],
	{ session, kind, cap, now }: { session: SessionId; kind: PostKind; cap: number; now: number },
): { readonly extra: boolean; readonly full: boolean } | "crew" | "session" {
	const recent = posts.filter(({ at }) => now - at < DAY);
	const made = recent.filter((post) => post.kind !== "full" && !post.extra);
	const own = made.filter((post) => post.session === session);
	if (made.length < cap && own.length < BOARD.session)
		return { extra: false, full: made.length + 1 >= cap && !recent.some((post) => post.kind === "full") };
	const extra = recent.filter((post) => post.extra);
	if (
		kind === "warning" &&
		extra.length < BOARD.extra &&
		extra.filter((post) => post.session === session).length < BOARD.extraSession
	)
		return { extra: true, full: false };
	return made.length >= cap ? "crew" : "session";
}

/** What of `posts` session `session` hasn't got, the oldest first, and what of it goes now. */
export function nextFor(
	posts: readonly Post[],
	session: SessionId,
	read: ReadTo | null,
	{ now, stands }: { readonly now: number; readonly stands: (post: Post) => boolean },
): { readonly go: readonly Post[]; readonly read: ReadTo; readonly left: number; readonly old: number } {
	const newest = posts.reduce((seq, post) => Math.max(seq, post.seq), read?.upTo ?? 0);
	const mine = (post: Post) => post.to.includes(session);
	const fresh = posts
		.filter(({ seq, session: by }) => seq > (read?.upTo ?? 0) && by !== session && read?.ahead.includes(seq) !== true)
		.sort((a, b) => a.seq - b.seq);
	const old: Post[] = [];
	const due = fresh.filter((post) => {
		if (post.kind === "claim" && !stands(post)) return false;
		if (mine(post)) return true;
		// New on the board, it gets what still matters, not all that was said.
		if (read === null) return post.kind === "claim" || (now - post.at < DAY && RANK[post.kind] === 1);
		if (post.kind === "claim" || now - post.at < DAY) return true;
		old.push(post);
		return false;
	});
	const rank = (post: Post) => (mine(post) ? 0 : RANK[post.kind]);
	const go: Post[] = [];
	let characters = 0;
	for (const post of due.toSorted((a, b) => rank(a) - rank(b) || a.seq - b.seq)) {
		characters += sizeOf(post);
		if (go.length > 0 && (go.length === BOARD.once.posts || characters > BOARD.once.characters)) break;
		go.push(post);
	}
	const left = due.filter((post) => !go.includes(post));
	const upTo = left.length === 0 ? newest : left[0]!.seq - 1;
	const ahead = [...(read?.ahead ?? []), ...go.map(({ seq }) => seq)].filter((seq) => seq > upTo);
	return {
		go: go.toSorted((a, b) => a.seq - b.seq),
		read: { upTo, ahead: ahead.toSorted((a, b) => a - b) },
		left: left.length,
		old: old.filter(({ seq }) => seq <= upTo).length,
	};
}

/** What goes first: those that keep others from going wrong. */
const RANK: Record<PostKind, number> = { warning: 1, patch: 1, full: 1, question: 2, claim: 2, note: 2, done: 2 };

const sizeOf = ({ text, name, files }: Post) =>
	text.length + name.length + files.reduce((sum, file) => sum + file.length + 2, 0) + 60;

/** `text` without control characters and without what looks like a key, by the forms that give one away. */
export const masked = (text: string): string =>
	text
		.replace(/\r\n?/g, "\n")
		.replace(/[^\P{C}\n\t]/gu, "")
		.replace(/:\/\/[^\s/@]+@/g, "://[hidden]@")
		.replace(KEY_START, "[hidden]")
		.replace(/\b(Bearer +)(?=[^\s]*\d)[^\s'"]{8,}/g, "$1[hidden]")
		.replace(/(?<![\w-])([\w-]*(?:token|secret|passw(?:or)?d|passphrase|api[-_]?key)[\w-]*=)[^\s'"]+/gi, "$1[hidden]")
		.replace(/\b(token|secret|password|passphrase|api[-_ ]?key)(: *["'`]?)(?=\S*\d)[^\s"'`]{6,}/gi, "$1$2[hidden]")
		.trim();
