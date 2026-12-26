// The menu items other plugins add to a machine's "+": they contribute to this registry, known to them by its name
// (`edgardo.machines.machine-actions`, version 1). Each gets the machine and the sessions of this Pi shown under it.

import type { MessageData, SessionId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { ComponentType } from "react";
import { web } from "./open.ts";

export type MachineAction = {
	readonly id: string;
	readonly title: MessageData;
	readonly icon?: ComponentType;
	/** Among each other; they stand below the machine's own items. */
	readonly order: number;
	readonly run: (at: { readonly machine: MachineId; readonly sessions: readonly SessionId[] }) => void;
};

export const MachineActions = web.registry<readonly MachineAction[], readonly MachineAction[]>("machine-actions", {
	version: 1,
});

/** Every plugin's items by their order, an id once. */
export function inOrder(lists: Iterable<readonly MachineAction[]>): readonly MachineAction[] {
	const found = new Map<string, MachineAction>();
	for (const list of lists) for (const action of list) if (!found.has(action.id)) found.set(action.id, action);
	return [...found.values()].sort((a, b) => a.order - b.order);
}
