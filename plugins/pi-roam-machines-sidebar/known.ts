// What the section knows and other parts of the page show too: the machines by name, for a session's label, and the
// projects as they are joined, for the window that says where one lives.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { useSyncExternalStore } from "react";
import type { Member } from "./joining.ts";
import { type Nest, NO_NEST } from "./nesting.ts";

export type Known = {
	/** The place the sidebar is drawn from. */
	readonly root: WorkspaceId | undefined;
	/** This Pi's own machine. */
	readonly here: MachineId | undefined;
	readonly machines: ReadonlyMap<string, { readonly name: string; readonly offline: boolean }>;
	readonly projects: readonly (readonly Member[])[];
	readonly nest: Nest;
	/** Whether each machine has its own group, so that no session needs a label. */
	readonly grouped: boolean;
};

let known: Known = {
	root: undefined,
	here: undefined,
	machines: new Map(),
	projects: [],
	nest: NO_NEST,
	grouped: false,
};
const readers = new Set<() => void>();
/** The machines a session's end names: those that aren't this device, none where each has its own group. */
let labelled: Known["machines"] | undefined;

export function tellKnown(next: Known): void {
	// The same map while nothing of it changes, so that telling something else draws no label again.
	if (next.machines !== known.machines || next.here !== known.here || next.grouped !== known.grouped)
		labelled = labelledOf(next);
	known = next;
	for (const reader of readers) reader();
}

function labelledOf({ grouped, here, machines }: Known): Known["machines"] | undefined {
	if (grouped) return undefined;
	return here === undefined ? machines : new Map([...machines].filter(([machine]) => machine !== here));
}

/** Calls `reader` at each change; answers how to stop. */
export const onKnown = (reader: () => void) => {
	readers.add(reader);
	return () => readers.delete(reader);
};
export const useKnown = (): Known => useSyncExternalStore(onKnown, () => known);
/** The machines a session's label names; `undefined`, and no redrawing, where no session has one. */
export const useLabelled = (): Known["machines"] | undefined => useSyncExternalStore(onKnown, () => labelled);
export const knownNow = (): Known => known;

/** Every project of the row `project` is in. */
export const idsOf = (project: string): readonly string[] =>
	known.projects.find((group) => group.some(({ id }) => id === project))?.map(({ id }) => id) ?? [project];
