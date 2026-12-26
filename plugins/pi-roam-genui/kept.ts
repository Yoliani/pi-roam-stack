// What a person did in a part, kept through a reload. The panel is drawn anew at each update: there the tab they are on
// stays, and what they filled in stays as long as the part asks the same.

import type { JsonValue, SessionId } from "@earendil-works/pi-roam/v1";
import { usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { createContext, useCallback, useContext, useMemo } from "react";
import type { Part } from "./spec.ts";
import { KeptSlot } from "./web-plugin.ts";

export type Drawing = {
	readonly session: SessionId;
	/** Names the drawing among the kept ones: its call, or the session's panel. */
	readonly place: string;
	readonly panel: boolean;
	readonly title: string;
};

export const DrawingContext = createContext<Drawing | undefined>(undefined);

export function useDrawing(): Drawing {
	const drawing = useContext(DrawingContext);
	if (drawing === undefined) throw new Error("genui: a part outside a drawing");
	return drawing;
}

/** The parts a drawing keeps, the last ones changed: a panel updated all day leaves no trail. */
const MOST = 60;

/**
 * `part`'s value, first `initial`. `read` takes a stored one, which may be of any shape, and answers `undefined` for one
 * it can't use. `answer`: it answers what the part asks, so it goes when the part asks something else.
 */
export function useKept<T extends JsonValue>(
	part: Part,
	initial: T,
	read: (value: JsonValue) => T | undefined,
	answer = false,
): readonly [T, (value: T) => void] {
	const { session, place, panel } = useDrawing();
	const [kept, setKept] = usePageSlot(KeptSlot, `${session}/${place}`);
	// A part may keep both how it is looked at and what it was answered: a table its order and its ticks.
	const key = useMemo(() => (answer ? `${part.at}?${panel ? hashOf(part) : ""}` : part.at), [part, answer, panel]);
	const stored = Object.hasOwn(kept, key) ? kept[key] : undefined;
	const value = (stored === undefined ? undefined : read(stored)) ?? initial;
	const set = useCallback(
		(next: T) =>
			setKept((before) => {
				const { [key]: _, ...others } = before;
				return Object.fromEntries([...Object.entries(others).slice(1 - MOST), [key, next]]);
			}),
		[key, setKept],
	);
	return [value, set];
}

/** A short name for what a part holds (FNV-1a). */
function hashOf(part: Part): string {
	let hash = 0x811c9dc5;
	for (const letter of JSON.stringify(part)) hash = Math.imul(hash ^ letter.charCodeAt(0), 0x01000193);
	return (hash >>> 0).toString(36);
}
