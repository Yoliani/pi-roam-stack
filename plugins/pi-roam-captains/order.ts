// The person's own order of the captains in the sidebar: what it says of a list, what a move makes of it, how it and
// their groups are kept, and the drag that moves a captain.

import type { Context, JsonValue, Preference, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import {
	type DragEvent,
	type PointerEvent,
	startTransition,
	useCallback,
	useLayoutEffect,
	useOptimistic,
	useRef,
	useState,
} from "react";

type Order = readonly WorkspaceId[];

/** How many captains that aren't listed keep their place: archived ones do, and deleted ones can't be told from them. */
export const AWAY_MAX = 100;

/** `rows` (by name) in `order`; those it doesn't name come last, the oldest first, as an id begins with its time. */
export function inOrder<Row extends { readonly row: WorkspaceId }>(rows: readonly Row[], order: Order): readonly Row[] {
	if (order.length === 0) return rows;
	const places = new Map(order.map((id, at) => [id, at]));
	const placeOf = ({ row }: Row) => places.get(row) ?? order.length;
	return [...rows].sort((a, b) => placeOf(a) - placeOf(b) || (a.row < b.row ? -1 : 1));
}

/** `order` once captain `id` of those `shown` stands before `before` (`null`: last). */
export function moved(order: Order, shown: Order, id: WorkspaceId, before: WorkspaceId | null): WorkspaceId[] {
	const listed = new Set(shown);
	const away = new Set(
		order
			.filter((one) => !listed.has(one))
			.sort()
			.slice(-AWAY_MAX),
	);
	const known = new Set(order);
	const rest = [
		...order.filter((one) => listed.has(one) || away.has(one)),
		...shown.filter((one) => !known.has(one)),
	].filter((one) => one !== id);
	const at = before === null ? -1 : rest.indexOf(before);
	return rest.toSpliced(at === -1 ? rest.length : at, 0, id);
}

const NO_READ = [] as const;

/**
 * What the person has of `preference` and its change, `undefined` while it isn't known: one made from the default would
 * lose what is kept. A change shows at once, and the next one starts from it. They are kept one after the other, so the
 * last one stays.
 */
export function useKept<Value extends JsonValue>(preference: Preference<Value>) {
	const { kind } = useHeld(MyPreferences, { key: preference.name }, NO_READ);
	const [kept, set] = usePreference(preference);
	const [value, show] = useOptimistic<Value, Value>(kept, (_, next) => next);
	const latest = useRef(value);
	useLayoutEffect(() => {
		latest.current = value;
	}, [value]);
	const before = useRef<Promise<void>>(Promise.resolve());
	const change = useCallback(
		(to: (value: Value) => Value, ctx: Context) => {
			const next = to(latest.current);
			latest.current = next;
			const saved = before.current.then(() => set(next, ctx));
			before.current = saved.catch(() => {});
			startTransition(async () => {
				show(next);
				await before.current;
			});
			return saved;
		},
		[set, show],
	);
	return { loading: kind === "loading", value, change: kind === "ready" ? change : undefined };
}

/** A part of the list as a drag sees it: its group's id (`null`: none), its captains, whether it is folded. */
type DragPart = { readonly group: string | null; readonly captains: Order; readonly folded: boolean };

/** Where a dragged captain lands: before a captain or at the end of a group, or in a folded group as a whole. */
export type Landing = {
	readonly group: string | null;
	/** `null`: last; `undefined`: wherever its order puts it. */
	readonly before: WorkspaceId | null | undefined;
	/** Where the line shows: at a side of a captain, or on a group's label. */
	readonly mark: { readonly row: WorkspaceId; readonly side: "before" | "after" } | "label";
};

const isSame = (a: Landing | undefined, b: Landing | undefined) =>
	a?.group === b?.group &&
	a?.before === b?.before &&
	(typeof a?.mark === "object" ? a.mark.side : a?.mark) === (typeof b?.mark === "object" ? b.mark.side : b?.mark);

/**
 * Drags a captain of `parts` with the mouse, on the drag its link has anyway: dropped on a chat it is still a mention.
 * Not with a finger, which scrolls the list.
 */
export function useCaptainDrag(
	parts: readonly DragPart[],
	move: ((id: WorkspaceId, to: Landing, ctx: Context) => Promise<unknown>) | undefined,
) {
	const { overlap, error } = useAction();
	const touched = useRef(false);
	const [dragged, setDragged] = useState<WorkspaceId>();
	const [landing, setLanding] = useState<Landing>();
	const end = () => {
		setDragged(undefined);
		setLanding(undefined);
	};
	/** Where the pointer is in the list; `undefined` where the dragged one stands already. */
	const landingAt = (section: Element, y: number): Landing | undefined => {
		// What is in a folded group has no box, but for the captain on screen.
		const lines = [...section.querySelectorAll<HTMLElement>("[data-captain-label], [data-captain]")]
			.map((line) => ({ line, box: line.getBoundingClientRect() }))
			.filter(({ box }) => box.height > 0);
		const at = lines.findLast(({ box }) => box.top <= y) ?? lines[0];
		if (at === undefined) return undefined;
		const captain = at.line.dataset.captain as WorkspaceId | undefined;
		const part = parts.find(({ group, captains }) =>
			captain === undefined ? (group ?? "") === at.line.dataset.captainLabel : captains.includes(captain),
		);
		if (part === undefined) return undefined;
		const { group, captains, folded } = part;
		const from = captains.indexOf(dragged!);
		if (folded) return from === -1 ? { group, before: undefined, mark: "label" } : undefined;
		const over = captain === undefined ? 0 : captains.indexOf(captain);
		const to = captain !== undefined && y >= at.box.top + at.box.height / 2 ? over + 1 : over;
		if (from !== -1 && (to === from || to === from + 1)) return undefined;
		const before = captains[to];
		return before === undefined
			? { group, before: null, mark: { row: captains.at(-1)!, side: "after" } }
			: { group, before, mark: { row: before, side: "before" } };
	};
	return {
		dragged,
		landing,
		error,
		/** On each captain. */
		source: (row: WorkspaceId) => ({
			onPointerDown: (event: PointerEvent) => {
				touched.current = event.pointerType === "touch";
			},
			onDragStart: (event: DragEvent) => {
				if (move === undefined || touched.current) return;
				event.dataTransfer.effectAllowed = "copyMove";
				setDragged(row);
			},
			onDragEnd: end,
		}),
		/** On the section. */
		target: {
			onDragOver: (event: DragEvent) => {
				if (dragged === undefined) return;
				event.preventDefault();
				event.dataTransfer.dropEffect = "move";
				const next = landingAt(event.currentTarget, event.clientY);
				if (!isSame(next, landing)) setLanding(next);
			},
			onDragLeave: (event: DragEvent) => {
				if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setLanding(undefined);
			},
			onDrop: (event: DragEvent) => {
				if (dragged === undefined) return;
				event.preventDefault();
				const to = landingAt(event.currentTarget, event.clientY);
				end();
				if (to === undefined || move === undefined) return;
				void overlap((ctx) => move(dragged, to, ctx));
			},
		},
	};
}
