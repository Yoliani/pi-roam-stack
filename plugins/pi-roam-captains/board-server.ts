// The crew's board on the server: who may post and read, what a session gets next, and what the captain is woken with.
// Each call's caller comes from its principal. A verifier gets nothing of what others say, by no answer and no refusal.

import {
	type Caller,
	type Ctx,
	epochNow,
	forbidden,
	invalid,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { masked, nextFor, overlapsOf, wakesCaptain } from "./board.ts";
import type { BoardNow, ClaimedFile, Delivery, Got, Member, News, Post, PostKind } from "./contract.ts";
import { HeldReports } from "./held.ts";
import { crewOf, sessionsIn } from "./members.ts";
import type { Led } from "./starts.ts";
import type { BoardReadRow, CaptainRow, CaptainStore } from "./store.ts";
import { fullText, postNews } from "./texts.ts";

type Root = Ctx<PiRoamPrincipal>;
type Store = Reference<typeof CaptainStore>;

/** The most posts one page has unless asked for another number. */
const PAGE = 20;

/** What the board's state says to a caller; `isBlind`: to a verifier's agent. */
export const boardState = (row: CaptainRow | undefined, isBlind: boolean) => ({
	cap: row?.boardCap ?? 0,
	seq: isBlind ? 0 : (row?.boardSeq ?? 0),
	tick: isBlind ? 0 : (row?.boardTick ?? 0),
});

type Asked = {
	readonly kind: PostKind;
	readonly text: string;
	readonly files: readonly ClaimedFile[];
	readonly to: readonly SessionId[];
	readonly call: string;
};

const nameLine = (name: string) => name.replace(/\s+/g, " ");

/** Who of `crew` the board reaches: no verifier, and nobody a harness works for. */
function readersOf(crew: readonly Member[], reads: readonly BoardReadRow[]): readonly Member[] {
	return crew.filter(
		({ session, role }) => role !== "verifier" && !reads.some((row) => row.session === session && row.apart),
	);
}

/** Posts for crew session `from` of captain `led`. */
export async function post(store: Store, led: Led, from: Member, asked: Asked, root: Root) {
	const { crew } = led;
	const { session } = from;
	const isBlind = from.role === "verifier";
	const { kind, call } = asked;
	if (kind === "full") throw invalid("args", "captains: only the board itself says that");
	if (isBlind && kind !== "warning")
		throw forbidden(
			"captains: as a verifier you can post a `warning` alone. Everything else belongs in your verdict.",
		);
	const text = masked(asked.text);
	if (text === "" && kind !== "claim" && kind !== "done")
		throw invalid("args", "captains: say in `text` what the others are to know");
	const members = await crewOf(led, root);
	const readers = readersOf(members, await store.boardReads({ crew }, root));
	// Whom it is to would tell a verifier who is there, so its warnings are to all.
	const to = isBlind ? [] : [...new Set(asked.to)].filter((each) => each !== session);
	for (const each of to)
		if (each !== led.session && !members.some((member) => member.session === each && member.role !== "verifier"))
			throw invalid(
				"args",
				`captains: session ${each} is not on this board. \`board\` says who is; or leave \`to\` out.`,
			);
	const atWork = new Set(readers.filter(({ state }) => state === "working").map((member) => member.session));
	const resting = members.filter((member) => to.includes(member.session) && !atWork.has(member.session));
	const away = !(await sessionsIn(led.captain, root)).some((each) => each.session === led.session);
	const at = epochNow();
	const name = nameLine(from.name);
	const files = isBlind ? [] : asked.files;
	const said = { kind, text, files: files.map(({ shown }) => shown) };
	const { refused, overlaps } = await store.post(
		{
			crew,
			members: members.map((member) => member.session),
			post: { session, name, kind, text, files: [...files], to, at },
			call,
			wake: wakesCaptain(kind, to, atWork)
				? { name, away, text: postNews(said, resting, to.length > 0 && !to.includes(led.session)) }
				: null,
			full: { name: "Board", away, text: fullText(led.boardCap) },
		},
		root,
	);
	await (await root.get(HeldReports, {})).look({ captain: led.captain }, root);
	if (refused !== "") throw forbidden(refusal(refused, kind, isBlind));
	const named = (each: SessionId) => nameLine(members.find((member) => member.session === each)?.name ?? "");
	return {
		overlaps: overlaps.map((found) => ({ ...found, name: named(found.session) })),
		resting: resting.map((member) => ({ session: member.session, name: nameLine(member.name) })),
	};
}

/** Why a post was not taken. A verifier hears nothing of how much the others said. */
function refusal(why: "off" | "crew" | "session", kind: PostKind, isBlind: boolean): string {
	if (isBlind) return "captains: this warning was not taken. Don't try again: put it first in your verdict.";
	if (why === "off") return "captains: your crew has no board now. Your captain hears of it in your report.";
	const what =
		why === "crew"
			? "your crew made as many posts as it may within 24 hours"
			: "you made as many posts as a session may within 24 hours";
	const then =
		kind === "warning"
			? "This warning is one too many as well: end your run with it, so that your captain hears it."
			: kind === "claim" || kind === "done"
				? "What you hold is changed all the same, only nobody is told."
				: "Go on without the board; what matters goes in your report. A few warnings still pass.";
	return `captains: not posted: ${what}. ${then}`;
}

/** What crew session `member` gets next; `null`: it gets nothing of the board. */
export async function newsFor(store: Store, led: Led, member: Member, got: Got, root: Root): Promise<Delivery | null> {
	if (led.boardCap === 0 || member.role === "verifier") return null;
	const { crew } = led;
	const { session } = member;
	await store.gotBoard({ crew, session, got }, root);
	const members = (await crewOf(led, root)).map((each) => each.session);
	const claims = await store.claims({ crew, members }, root);
	const read = got.read === null ? null : { ...got.read, upTo: Math.max(got.read.upTo, led.boardSince) };
	const posts = await store.postsSince({ crew, after: read?.upTo ?? led.boardSince }, root);
	const next = nextFor(posts, session, read, {
		now: epochNow(),
		stands: (each) => claims.some((claim) => claim.session === each.session && claim.seq === each.seq),
	});
	const own = claims.find((claim) => claim.session === session)?.files ?? [];
	const news = next.go.map((each): News => {
		const theirs = each.kind === "claim" ? claims.find((claim) => claim.seq === each.seq) : undefined;
		return { ...each, mine: each.to.includes(session), overlaps: overlapsOf(own, theirs?.files ?? []) };
	});
	return { news, read: next.read, left: next.left, old: next.old };
}

/** The run of `session` ended: a question only to it that it didn't get goes to the captain, with its report. */
export async function handUnread(store: Store, led: Led, session: SessionId, root: Root): Promise<void> {
	if (led.boardCap === 0) return;
	const { crew } = led;
	const asked = await store.askedOnly({ crew, session, now: epochNow() }, root);
	if (asked.length === 0) return;
	const read = (await store.boardReads({ crew }, root)).find((row) => row.session === session)?.read ?? null;
	const unread = asked.filter(({ seq }) => read === null || (seq > read.upTo && !read.ahead.includes(seq)));
	if (unread.length === 0) return;
	const members = await crewOf(led, root);
	const away = !(await sessionsIn(led.captain, root)).some((each) => each.session === led.session);
	const wake = (each: Post) => ({
		name: each.name,
		away,
		text: postNews(
			each,
			members.filter((member) => each.to.includes(member.session)),
			true,
		),
	});
	await store.handOver(
		{ crew, posts: unread.map((each) => ({ seq: each.seq, wake: wake(each) })), at: epochNow() },
		root,
	);
}

/** The board for `caller`: a person, the captain's own agent, or one of its crew's that may read it. */
export async function boardFor(
	store: Store,
	led: Led,
	caller: Caller,
	{ before, limit = PAGE }: { readonly before?: number | undefined; readonly limit?: number | undefined },
	root: Root,
): Promise<BoardNow> {
	const crew = await crewOf(led, root);
	if (caller.kind === "agent" && caller.session !== led.session) {
		const member = crew.find((each) => each.session === caller.session);
		if (member === undefined || member.role === "verifier")
			throw forbidden("captains: the board is for the captain and those of its crew that do the work");
	}
	const { crew: thing, boardCap: cap } = led;
	const reads = await store.boardReads({ crew: thing }, root);
	const total = (part: "posts" | "characters") => reads.reduce((sum, row) => sum + row[part], 0);
	const delivered = { posts: total("posts"), characters: total("characters") };
	if (cap === 0) return { cap, used: 0, posts: [], next: null, claims: [], overlaps: [], apart: [], delivered };
	const page = await store.posts({ crew: thing, limit: limit + 1, ...(before === undefined ? {} : { before }) }, root);
	const posts = page.slice(0, limit);
	const claims = await store.claims({ crew: thing, members: crew.map(({ session }) => session) }, root);
	const of = (session: SessionId) => {
		const member = crew.find((each) => each.session === session);
		return { session, name: nameLine(member?.name ?? "") };
	};
	return {
		cap,
		used: await store.postsUsed({ crew: thing, now: epochNow() }, root),
		posts,
		next: page.length > limit ? posts.at(-1)!.seq : null,
		claims: claims.map(({ session, files, at }) => ({
			...of(session),
			files: files.map(({ shown }) => shown),
			at,
			atWork: crew.some((each) => each.session === session && each.state === "working"),
		})),
		overlaps: claims.flatMap((one, index) =>
			claims.slice(index + 1).flatMap((other) => {
				const files = [...new Set([...overlapsOf(one.files, other.files), ...overlapsOf(other.files, one.files)])];
				return files.length === 0 ? [] : [{ sessions: [of(one.session), of(other.session)], files }];
			}),
		),
		apart: crew.flatMap(({ session, role }): BoardNow["apart"] => {
			if (role === "verifier") return [{ ...of(session), why: "verifier" }];
			return reads.some((row) => row.session === session && row.apart) ? [{ ...of(session), why: "harness" }] : [];
		}),
		delivered,
	};
}
