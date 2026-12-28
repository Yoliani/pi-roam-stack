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

export function tellKnown(next: Known): void {
	known = next;
	for (const reader of readers) reader();
}

/** Calls `reader` at each change; answers how to stop. */
export const onKnown = (reader: () => void) => {
	readers.add(reader);
	return () => readers.delete(reader);
};
export const useKnown = (): Known => useSyncExternalStore(onKnown, () => known);
/** The machines a session's label names; `undefined`, and no redrawing, where no session has one. */
export const useLabelled = (): Known["machines"] | undefined =>
	useSyncExternalStore(onKnown, () => (known.grouped ? undefined : known.machines));
export const knownNow = (): Known => known;

/** Every project of the row `project` is in. */
export const idsOf = (project: string): readonly string[] =>
	known.projects.find((group) => group.some(({ id }) => id === project))?.map(({ id }) => id) ?? [project];
