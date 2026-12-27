// The looks on the page: one reader of the person's preference for every icon, resolved for each project once, so a
// sidebar with hundreds of sessions reads nothing more. A change shows before the server has it.

import { useAction } from "@earendil-works/pi-roam/v1/web";
import { usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useLayoutEffect, useSyncExternalStore } from "react";
import { knownNow, onKnown } from "./known.ts";
import { type Kept, type Look, lookOf } from "./looks.ts";
import { Looks } from "./preferences.ts";

let saved: readonly Kept[] = [];
/** What the person just chose, until the server says it too. */
let chosen: { readonly value: readonly Kept[]; answered: boolean } | undefined;
let resolved: ReadonlyMap<string, Look> = new Map();
const readers = new Set<() => void>();

/** Every look as it shows now. */
export const looksNow = (): readonly Kept[] => chosen?.value ?? saved;

/** Every project's look, a joined one's under each of its ids. A look that stays is the same object. */
function resolve(): void {
	const kept = looksNow();
	const next = new Map<string, Look>();
	const put = (id: string, look: Look) => {
		const was = resolved.get(id);
		next.set(id, was !== undefined && was.icon === look.icon && was.color === look.color ? was : look);
	};
	for (const each of kept) put(each.project, each);
	if (kept.length > 0)
		for (const group of knownNow().projects) {
			if (group.length === 1) continue;
			const ids = group.map(({ id }) => id);
			const look = lookOf(kept, ids);
			if (look !== undefined) for (const id of ids) put(id, look);
		}
	resolved = next;
	for (const reader of readers) reader();
}
onKnown(resolve);

function subscribe(reader: () => void): () => void {
	readers.add(reader);
	return () => readers.delete(reader);
}

/** The look of `project` as its row has it; `undefined`: none. */
export const useLook = (project: string | undefined): Look | undefined =>
	useSyncExternalStore(subscribe, () => (project === undefined ? undefined : resolved.get(project)));

/** Keeps the person's looks read for the page's life; draws nothing. */
export function LooksHold() {
	const [value] = usePreference(Looks);
	useLayoutEffect(() => {
		saved = value;
		if (chosen?.answered === true) chosen = undefined;
		resolve();
	}, [value]);
	return null;
}

/** Changes the looks: shown at once, and back as they were if the server refuses. */
export function useKeepLooks() {
	const [, set] = usePreference(Looks);
	const { overlap, error } = useAction();
	const keep = async (next: readonly Kept[]) => {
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
