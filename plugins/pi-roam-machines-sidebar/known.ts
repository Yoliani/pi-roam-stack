// What the section knows and other parts of the page show too: the machines by name, for a session's label, and the
// projects as they are joined, for the window that says where one lives.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { useSyncExternalStore } from "react";
import type { Member } from "./joining.ts";

export type Known = {
	/** The place the sidebar is drawn from. */
	readonly root: WorkspaceId | undefined;
	/** This Pi's own machine: what runs there needs no label. */
	readonly here: MachineId | undefined;
	readonly machines: ReadonlyMap<string, { readonly name: string; readonly offline: boolean }>;
	readonly projects: readonly (readonly Member[])[];
	/** Whether each machine has its own group, so that no session needs a label. */
	readonly grouped: boolean;
};

let known: Known = { root: undefined, here: undefined, machines: new Map(), projects: [], grouped: false };
const readers = new Set<() => void>();

export function tellKnown(next: Known): void {
	known = next;
	for (const reader of readers) reader();
}

const subscribe = (reader: () => void) => {
	readers.add(reader);
	return () => readers.delete(reader);
};
export const useKnown = (): Known => useSyncExternalStore(subscribe, () => known);
export const knownNow = (): Known => known;
