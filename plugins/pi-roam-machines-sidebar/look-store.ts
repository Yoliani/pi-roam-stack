// The looks and descriptions on the page: one reader of each preference for every row, resolved for each project once,
// so a sidebar with hundreds of sessions reads nothing more. A change shows before the server has it.

import type { Preference } from "@earendil-works/pi-roam/v1";
import { useAction } from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useLayoutEffect, useSyncExternalStore } from "react";
import { knownNow, onKnown } from "./known.ts";
import { type Described, descriptionOf, type Kept, type Look, lookOf } from "./looks.ts";
import { Descriptions, Looks } from "./preferences.ts";

/**
 * One kept list with a value for each project, resolved for the projects joined in a row as `ofRow` takes it. A value
 * that stays the same (`same`) is the same object, so that only the rows that change are drawn again.
 */
function keptStore<Each extends { readonly project: string }, Value>(
	preference: Preference<Each[]>,
	{
		ofRow,
		pick,
		same,
	}: {
		readonly ofRow: (kept: readonly Each[], ids: readonly string[]) => Value | undefined;
		readonly pick: (each: Each) => Value;
		readonly same: (a: Value, b: Value) => boolean;
	},
) {
	let saved: readonly Each[] = [];
	/** What the person just chose, until the server says it too. */
	let chosen: { readonly value: readonly Each[]; answered: boolean } | undefined;
	let resolved: ReadonlyMap<string, Value> = new Map();
	const readers = new Set<() => void>();

	/** All as it shows now. */
	const now = (): readonly Each[] => chosen?.value ?? saved;

	/** Every project's value, a joined one's under each of its ids. */
	function resolve(): void {
		const kept = now();
		const next = new Map<string, Value>();
		const put = (id: string, value: Value) => {
			const was = resolved.get(id);
			next.set(id, was !== undefined && same(was, value) ? was : value);
		};
		for (const each of kept) put(each.project, pick(each));
		if (kept.length > 0)
			for (const group of knownNow().projects) {
				if (group.length === 1) continue;
				const ids = group.map(({ id }) => id);
				const value = ofRow(kept, ids);
				if (value !== undefined) for (const id of ids) put(id, value);
			}
		resolved = next;
		for (const reader of readers) reader();
	}
	onKnown(resolve);

	const subscribe = (reader: () => void) => {
		readers.add(reader);
		return () => readers.delete(reader);
	};

	/** The value of `project` as its row has it; `undefined`: none. */
	const useValue = (project: string | undefined): Value | undefined =>
		useSyncExternalStore(subscribe, () => (project === undefined ? undefined : resolved.get(project)));

	/** Keeps the person's list read for the page's life. */
	function useHold(): void {
		const [value] = usePreference(preference);
		useLayoutEffect(() => {
			saved = value;
			if (chosen?.answered === true) chosen = undefined;
			resolve();
		}, [value]);
	}

	/** Changes the list: shown at once, and back as it was if the server refuses. */
	function useKeep() {
		const [, set] = usePreference(preference);
		const { overlap, error } = useAction();
		const keep = async (next: readonly Each[]) => {
			const mine = { value: next, answered: false };
			const before = saved;
			chosen = mine;
			resolve();
			const reply = await overlap((ctx) => set([...next], ctx));
			// A later choice is on its way: it stands.
			if (chosen !== mine) return;
			if (reply.kind === "done" && saved === before) mine.answered = true;
			else chosen = undefined;
			resolve();
		};
		return { keep, error };
	}

	return { now, useValue, useHold, useKeep };
}

const looks = keptStore<Kept, Look>(Looks, {
	ofRow: lookOf,
	pick: (each) => each,
	same: (a, b) => a.icon === b.icon && a.color === b.color,
});
const descriptions = keptStore<Described, string>(Descriptions, {
	ofRow: (kept, ids) => descriptionOf(kept, ids) || undefined,
	pick: ({ description }) => description,
	same: (a, b) => a === b,
});

export const looksNow = looks.now;
export const useLook = looks.useValue;
export const useKeepLooks = looks.useKeep;
export const descriptionsNow = descriptions.now;
export const useDescription = descriptions.useValue;
export const useKeepDescriptions = descriptions.useKeep;

/** Keeps the person's looks and descriptions read for the page's life; draws nothing. */
export function LooksHold() {
	looks.useHold();
	descriptions.useHold();
	return null;
}
