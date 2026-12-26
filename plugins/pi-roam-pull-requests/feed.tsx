// The sessions' pull requests as the page knows them: every badge and tab says which session it shows, and one
// component on the page (`PullsFeed`) asks for all of them at once, again each minute while the page is seen.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useEffectEvent, useRef, useSyncExternalStore } from "react";
import { type Place, Pulls, type SessionPulls } from "./contract.ts";

const EVERY_MS = 60_000;
/** Rows that show together ask together. */
const GATHER_MS = 120;
/** What the server takes at once. */
const MAX = 200;
/** Parts that see one end of work see it within this. */
const SAME_END_MS = 2000;

const shown = new Map<SessionId, { readonly place: Place; count: number }>();
const answers = new Map<SessionId, SessionPulls>();
const readers = new Set<() => void>();
/** The order reads were asked in, and which one each session's answer is of: a slow one never undoes a later one's. */
let asked = 0;
const answeredBy = new Map<SessionId, number>();
/** Sessions whose agent works, by how many parts of the page say so. */
const working = new Map<SessionId, number>();
/** When each session's end of work was last read: its badge and its line under the message box both see it. */
const endedAt = new Map<SessionId, number>();
let ask: ((sessions: readonly SessionId[], fresh: boolean, ended?: boolean) => Promise<void>) | undefined;
let gathering: { sessions: Set<SessionId>; timer: ReturnType<typeof setTimeout> } | undefined;

function subscribe(reader: () => void): () => void {
	readers.add(reader);
	return () => readers.delete(reader);
}

function gather(session: SessionId): void {
	gathering ??= {
		sessions: new Set(),
		timer: setTimeout(() => {
			const sessions = [...(gathering?.sessions ?? [])];
			gathering = undefined;
			void ask?.(sessions, false);
		}, GATHER_MS),
	};
	gathering.sessions.add(session);
}

/** Reads a session's pull requests anew, past what was remembered. */
export function readAnew(session: SessionId): Promise<void> {
	return ask?.([session], true) ?? Promise.resolve();
}

/**
 * Says whether the agent of `session` works, which keeps what its branch has for it, and reads anew once it ends: it may
 * have pushed, or opened one.
 */
export function useWork(session: SessionId, works: boolean): void {
	useEffect(() => {
		if (!works) return;
		working.set(session, (working.get(session) ?? 0) + 1);
		return () => {
			const left = (working.get(session) ?? 1) - 1;
			if (left > 0) working.set(session, left);
			else working.delete(session);
		};
	}, [session, works]);
	const was = useRef(works);
	useEffect(() => {
		const ended = was.current && !works;
		was.current = works;
		if (!ended || Date.now() - (endedAt.get(session) ?? 0) < SAME_END_MS) return;
		endedAt.set(session, Date.now());
		void ask?.([session], true, true);
	}, [session, works]);
}

/** The pull requests of `session`; `undefined` until read, and for a reader who may not. */
export function useSessionPulls(session: SessionId): SessionPulls | undefined {
	const where = useConversationLocation(session, undefined);
	const ready = where.kind !== "loading";
	const at = where.kind === "ready" ? where.chosen : null;
	const machine = at?.machine;
	const folder = at?.folder;
	useEffect(() => {
		if (!ready) return;
		const at: Location | undefined = machine === undefined || folder === undefined ? undefined : { machine, folder };
		const place: Place = at === undefined ? { session } : { session, at };
		const entry = { place, count: (shown.get(session)?.count ?? 0) + 1 };
		shown.set(session, entry);
		gather(session);
		return () => {
			const now = shown.get(session);
			if (now === undefined) return;
			now.count -= 1;
			if (now.count === 0) shown.delete(session);
		};
	}, [session, ready, machine, folder]);
	return useSyncExternalStore(subscribe, () => answers.get(session));
}

/** Asks for what shows; draws nothing. */
export function PullsFeed() {
	const hold = useHeld(Pulls, {}, []);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(held);
	const read = useEffectEvent(async (sessions: readonly SessionId[], fresh: boolean, ended = false) => {
		const places = sessions.flatMap((session): Place[] => {
			const place = shown.get(session)?.place;
			if (place === undefined) return [];
			return [ended || working.has(session) ? { ...place, worked: true } : place];
		});
		if (held === undefined) return;
		asked += 1;
		const mine = asked;
		for (let at = 0; at < places.length; at += MAX) {
			const reply = await overlap((ctx) => held.plain.of({ places: places.slice(at, at + MAX), fresh }, ctx));
			// A read that failed keeps what was known.
			if (reply.kind !== "done") continue;
			for (const answer of reply.value) {
				if ((answeredBy.get(answer.session) ?? 0) > mine) continue;
				answeredBy.set(answer.session, mine);
				const was = answers.get(answer.session);
				const kept = answer.pulls.length === 0 && answer.problem !== undefined && was !== undefined;
				answers.set(answer.session, kept ? { ...was, problem: answer.problem } : answer);
			}
			for (const reader of readers) reader();
		}
	});
	useEffect(() => {
		if (held === undefined) return;
		const all = () => {
			if (document.visibilityState === "visible") void read([...shown.keys()], false);
		};
		const mine: typeof ask = (sessions, fresh, ended) => read(sessions, fresh, ended);
		ask = mine;
		all();
		const timer = setInterval(all, EVERY_MS);
		document.addEventListener("visibilitychange", all);
		return () => {
			if (ask === mine) ask = undefined;
			clearInterval(timer);
			document.removeEventListener("visibilitychange", all);
		};
	}, [held]);
	return null;
}
