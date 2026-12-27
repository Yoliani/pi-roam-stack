// The person's own order of the captains in the sidebar: what it says of a list, what a move makes of it, how it is
// kept, and the drag that moves one.

import type { Context, WorkspaceId } from "@earendil-works/pi-roam/v1";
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
import { CaptainOrder } from "./preferences.ts";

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
 * The person's order and its change, `undefined` while it isn't known: one made from the default would lose what is
 * kept. A change shows at once, and the next one starts from it. They are kept one after the other, so the last one
 * stays.
 */
export function useCaptainOrder() {
	const { kind } = useHeld(MyPreferences, { key: CaptainOrder.name }, NO_READ);
	const [kept, set] = usePreference(CaptainOrder);
	const [order, show] = useOptimistic<Order, Order>(kept, (_, next) => next);
	const latest = useRef(order);
	useLayoutEffect(() => {
		latest.current = order;
	}, [order]);
	const before = useRef<Promise<void>>(Promise.resolve());
	const change = useCallback(
		(to: (order: Order) => WorkspaceId[], ctx: Context) => {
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
	return { loading: kind === "loading", order, change: kind === "ready" ? change : undefined };
}

/** Where a dragged captain lands: before a captain, or after the last. */
type Landing = { readonly row: WorkspaceId; readonly side: "before" | "after" };

/**
 * Drags a captain of those `shown` with the mouse, on the drag its link has anyway: dropped on a chat it is still a
 * mention. Not with a finger, which scrolls the list.
 */
export function useCaptainDrag(
	shown: Order,
	move: ((id: WorkspaceId, before: WorkspaceId | null, ctx: Context) => Promise<void>) | undefined,
) {
	const { overlap, error } = useAction();
	const touched = useRef(false);
	const [dragged, setDragged] = useState<WorkspaceId>();
	const [landing, setLanding] = useState<Landing>();
	const end = () => {
		setDragged(undefined);
		setLanding(undefined);
	};
	/** Where the pointer is among the captains; `undefined` where the dragged one stands already. */
	const landingAt = (section: Element, y: number): Landing | undefined => {
		const next = [...section.querySelectorAll<HTMLElement>("[data-captain]")].findIndex((item) => {
			const box = item.getBoundingClientRect();
			return y < box.top + box.height / 2;
		});
		const at = next === -1 ? shown.length : next;
		const from = shown.indexOf(dragged!);
		if (at === from || at === from + 1) return undefined;
		return at < shown.length ? { row: shown[at]!, side: "before" } : { row: shown.at(-1)!, side: "after" };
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
				if (next?.row !== landing?.row || next?.side !== landing?.side) setLanding(next);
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
				void overlap((ctx) => move(dragged, to.side === "before" ? to.row : null, ctx));
			},
		},
	};
}
