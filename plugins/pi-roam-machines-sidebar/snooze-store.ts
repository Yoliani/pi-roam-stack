// The snoozes on the page: how each session stands now (`snooze.ts`), read again as time passes and as the person's
// questions change; what the lists leave out for it; and the one place that writes the marks.

import {
	type Context,
	MyMarks,
	type SelectionRow,
	type SessionId,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { type PlainAccess, useAction, useHeld, useSelection } from "@earendil-works/pi-roam/v1/web";
import type { RailRow } from "@earendil-works/pi-roam/v1/web/coding";
import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { asksOf, useAsks, useAsksOf } from "./asked.tsx";
import { SnoozedSessions } from "./selections.ts";
import { type Facts, NONE, type Snooze, Snoozed, SnoozeTerms, sameSnooze, snoozeOf, type Terms } from "./snooze.ts";

type SessionRow = SelectionRow<WorkspaceId>;
/** The coding app's mark on a session the person pinned: it stands in Pinned, whatever its snooze says. */
export const PINNED = "pi.coding.pinned";

/** How often the time is read again. An interval, not a timer to a moment: a sleep or a changed clock can't miss it. */
const TICK = 15_000;
const ticks = new Set<() => void>();
let now = Date.now();
let ticking: ReturnType<typeof setInterval> | undefined;

function tick(): void {
	now = Date.now();
	for (const each of ticks) each();
}

function subscribe(each: () => void): () => void {
	ticks.add(each);
	if (ticking === undefined) {
		now = Date.now();
		ticking = setInterval(tick, TICK);
		// A page in the background is told the time rarely, a computer asleep not at all.
		document.addEventListener("visibilitychange", tick);
		window.addEventListener("focus", tick);
	}
	return () => {
		ticks.delete(each);
		if (ticks.size > 0) return;
		clearInterval(ticking);
		ticking = undefined;
		document.removeEventListener("visibilitychange", tick);
		window.removeEventListener("focus", tick);
	};
}
const quiet = () => () => undefined;

/** The time now, to the tick, for what is drawn by it; `off`: nothing is, and nothing ticks. */
export const useNow = (off = false): number => useSyncExternalStore(off ? quiet : subscribe, () => (off ? 0 : now));

/** Where a snooze does nothing: a captain's chat and crew, while the sidebar has their own section. */
let apart: ReadonlySet<string> = new Set();
/** How many sessions right in each place are snoozed, for the places that show none. */
let counts: ReadonlyMap<string, number> = new Map();
const readers = new Set<() => void>();
const read = (reader: () => void) => {
	readers.add(reader);
	return () => readers.delete(reader);
};

/** Whether the lists here have the session, so that it can be snoozed out of them. */
export const isListed = (parent: string | undefined, marks: Facts["marks"]): boolean =>
	marks[PINNED] !== true && (parent === undefined || !apart.has(parent));

const isMarked = ({ marks }: Pick<Facts, "marks">) => marks[Snoozed.name] === true;

/** A row of the coding app's that is a session here: its facts, and the place it is in. */
function factsOf(row: RailRow): (Facts & { readonly parent: string | undefined }) | undefined {
	if (row.kind !== "workspace" || row.presence.kind !== "present") return undefined;
	return { ...row.presence, parent: row.path.at(-2) };
}

/** How a session's row stands, wherever the app draws it. */
export function useSnoozeOf(row: RailRow): Snooze {
	const facts = factsOf(row);
	const marked = facts !== undefined && isMarked(facts);
	const asks = useAsksOf(marked ? row.workspace : undefined);
	const at = useNow(!marked);
	useSyncExternalStore(read, () => apart);
	return marked && isListed(facts.parent, facts.marks) ? snoozeOf(facts, asks, at) : NONE;
}

/** The same at this moment, for a menu. */
export function snoozeNow(row: RailRow): Snooze {
	const facts = factsOf(row);
	return facts !== undefined && isListed(facts.parent, facts.marks)
		? snoozeOf(facts, asksOf(row.workspace), Date.now())
		: NONE;
}

export type Snoozes = ReadonlyMap<string, Snooze>;
const NO_SNOOZES: Snoozes = new Map();

/** How each of `rows` with a snooze stands; the same map while nothing in it changes. */
export function useSnoozes(rows: readonly SessionRow[]): Snoozes {
	const marked = useMemo(() => rows.filter(isMarked), [rows]);
	const asks = useAsks();
	const at = useNow(marked.length === 0);
	const last = useRef(NO_SNOOZES);
	return useMemo(() => {
		const next = new Map<string, Snooze>();
		for (const row of marked) {
			const snooze = snoozeOf(row, asks(row.row), at);
			if (snooze.kind !== "none") next.set(row.row, snooze);
		}
		const was = last.current;
		if (next.size !== was.size || [...next].some(([row, snooze]) => !sameSnooze(was.get(row) ?? NONE, snooze)))
			last.current = next;
		return last.current;
	}, [marked, asks, at]);
}

/** Every session below `root` the person snoozed, however long nothing was said in it. */
function useMarked(root: WorkspaceId): readonly SessionRow[] | undefined {
	const list = useSelection(SnoozedSessions, { workspace: root, screen: CodingApp });
	const { run } = useAction();
	const more = list.kind === "ready" && list.moreAfter ? list.more : undefined;
	const count = list.kind === "ready" ? list.rows.length : 0;
	// All of them: one on a later page may be the one that waits.
	// biome-ignore lint/correctness/useExhaustiveDependencies: each page in asks for the next
	useEffect(() => {
		if (more !== undefined) void run(more);
	}, [more, count, run]);
	return list.kind === "ready" ? list.rows : undefined;
}

export type Listed = {
	/** What the lists show: those that are back first. */
	readonly rows: readonly SessionRow[];
	/** What they leave out, the soonest back first. */
	readonly snoozed: readonly SessionRow[];
	readonly snoozes: Snoozes;
};

/**
 * Of `rows`, the sessions the lists have as far as they are read, what shows and what is snoozed. One that is snoozed or
 * back is there even where the list wasn't read as far.
 */
export function useListed(root: WorkspaceId, rows: readonly SessionRow[], captains: ReadonlySet<string>): Listed {
	const marked = useMarked(root);
	const all = useMemo(() => {
		if (marked === undefined || marked.length === 0) return rows;
		const there = new Set(rows.map(({ row }) => row));
		const more = marked.filter(
			({ row, parent, marks }) => !there.has(row) && !captains.has(parent) && marks[PINNED] !== true,
		);
		return more.length === 0 ? rows : [...rows, ...more];
	}, [rows, marked, captains]);
	const unpinned = useMemo(() => all.filter(({ marks }) => marks[PINNED] !== true), [all]);
	const snoozes = useSnoozes(unpinned);
	const listed = useMemo((): Listed => {
		if (snoozes.size === 0) return { rows: all, snoozed: NO_ROWS, snoozes };
		const kindOf = ({ row }: SessionRow) => snoozes.get(row)?.kind;
		const untilOf = ({ row }: SessionRow) => {
			const snooze = snoozes.get(row);
			return snooze?.kind === "snoozed" && snooze.until !== 0 ? snooze.until : Number.POSITIVE_INFINITY;
		};
		const until = (a: SessionRow, b: SessionRow) => {
			const [x, y] = [untilOf(a), untilOf(b)];
			return x === y ? b.touchedAt - a.touchedAt : x - y;
		};
		return {
			rows: [
				...all.filter((row) => kindOf(row) === "back"),
				...all.filter((row) => kindOf(row) === undefined || kindOf(row) === "none"),
			],
			snoozed: all.filter((row) => kindOf(row) === "snoozed").sort(until),
			snoozes,
		};
	}, [all, snoozes]);
	useLayoutEffect(() => {
		const next = new Map<string, number>();
		for (const { parent } of listed.snoozed) next.set(parent, (next.get(parent) ?? 0) + 1);
		apart = captains;
		counts = next;
		for (const reader of readers) reader();
	}, [listed, captains]);
	return listed;
}
const NO_ROWS: readonly never[] = [];

/** How many sessions right in any of `places` are snoozed. */
export function useSnoozedIn(places: readonly string[]): number {
	const all = useSyncExternalStore(read, () => counts);
	return places.reduce((sum, place) => sum + (all.get(place) ?? 0), 0);
}

type Marks = Pick<PlainAccess<typeof MyMarks>, "set">;
/** Keeps what the person says of `session`, `null`: no snooze. Answers why it can't. */
export type KeepSnooze = (session: SessionId, terms: Terms | null) => Promise<string | undefined>;
let keep: KeepSnooze | undefined;
function setKeep(next: KeepSnooze | undefined): void {
	keep = next;
	for (const reader of readers) reader();
}

/** In an order in which a write that fails halfway leaves the session shown. */
async function write(marks: Marks, session: SessionId, terms: Terms | null, ctx: Context): Promise<void> {
	const set = (mark: string, value: unknown) => marks.set({ workspace: session, row: session, mark, value }, ctx);
	if (terms === null) {
		await set(Snoozed.name, false);
		await set(SnoozeTerms.name, "");
	} else {
		await set(SnoozeTerms.name, JSON.stringify(terms));
		await set(Snoozed.name, true);
	}
}

const NO_READ = [] as const;

/** Holds the writer for the page's life: a menu's item has no place of its own in it. */
export function useHoldsWriter(): void {
	const hold = useHeld(MyMarks, {}, NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(held);
	useLayoutEffect(() => {
		if (held === undefined) return;
		setKeep(async (session, terms) => {
			const reply = await overlap((ctx) => write(held.plain, session, terms, ctx));
			return reply.kind === "failed" ? reply.error : undefined;
		});
		return () => setKeep(undefined);
	}, [held, overlap]);
}

/** Writes a snooze; `undefined`: it can't yet. */
export const useSnoozeWriter = (): KeepSnooze | undefined => useSyncExternalStore(read, () => keep);

/** Brings `session` back now, marked and at the top of its list until it is opened. Answers why it can't. */
export const bringBack = async (session: SessionId): Promise<string | undefined> =>
	keep?.(session, { kind: "back", why: "hand" });

/**
 * Keeps that a session is back, and ends its snooze once the person opens it or writes in it: `shown` is the session on
 * screen. One snoozed while it is on screen, from another device, stays so until then.
 */
export function useKeeper(root: WorkspaceId, shown: string | undefined): void {
	const rows = useMarked(root);
	const snoozes = useSnoozes(rows ?? NO_ROWS);
	const writes = useSnoozeWriter();
	const visible = useSyncExternalStore(onVisible, () => document.visibilityState === "visible");
	/** The writes under way or done, by what they were for. */
	const written = useRef(new Set<string>());
	/** What is on screen, and the time of its last message as it was first seen snoozed there (`0`: it isn't). */
	const seen = useRef<{ readonly session: string | undefined; readonly touchedAt: number } | undefined>(undefined);
	useEffect(() => {
		if (rows === undefined || writes === undefined) return;
		const once = (row: SessionRow, terms: Terms | null) => {
			const key = `${row.row} ${row.marks[SnoozeTerms.name]} ${terms === null}`;
			if (written.current.has(key)) return;
			written.current.add(key);
			// Again at the next change, if it couldn't be written.
			void writes(sessionOf(row.row), terms).finally(() => written.current.delete(key));
		};
		if (seen.current?.session !== shown) seen.current = undefined;
		const before = seen.current;
		for (const row of rows) {
			const snooze = snoozes.get(row.row);
			if (snooze === undefined || snooze.kind === "none") continue;
			if (row.row === shown && visible) {
				const opened = before === undefined;
				const wrote = !opened && before.touchedAt !== 0 && row.touchedAt > before.touchedAt + SETTLES;
				if (snooze.kind === "back" || opened || wrote) {
					once(row, null);
					continue;
				}
			}
			if (snooze.kind === "back" && !snooze.kept) once(row, { kind: "back", why: snooze.why });
		}
		const row = rows.find((each) => each.row === shown);
		if (visible || before !== undefined)
			seen.current = {
				session: shown,
				touchedAt: row === undefined ? 0 : before?.touchedAt || row.touchedAt,
			};
	}, [rows, snoozes, writes, shown, visible]);
}

/** How far a session's time may move though nobody wrote in it, in ms: its worker's first start tells it otherwise. */
const SETTLES = 1_000;

const onVisible = (each: () => void) => {
	document.addEventListener("visibilitychange", each);
	return () => document.removeEventListener("visibilitychange", each);
};
