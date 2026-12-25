// What a machine's Pi has, as the page last read it: the sidebar's rows and the panel's title and project share it.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { type RemoteAnswer, RemoteSessions } from "./remote.ts";

/** A machine's Pi as read: its last good answer (none yet: still reading, or never read) and why the last read failed. */
type RemoteList = { readonly answer?: RemoteAnswer; readonly error?: string | undefined };

const lists = new Map<MachineId, RemoteList>();
const readers = new Set<() => void>();
const NONE: RemoteList = {};
/** How often a list with a session at work is read again. */
const WORKING_MS = 20_000;

function subscribe(reader: () => void): () => void {
	readers.add(reader);
	return () => readers.delete(reader);
}

function keep(machine: MachineId, list: RemoteList): void {
	lists.set(machine, list);
	for (const reader of readers) reader();
}

/** Who reads each list again when asked (`readAgain`). */
const rereads = new Map<MachineId, Set<() => Promise<void>>>();

/** Reads the list of `machine` again, where one shows: something was just made there. Resolves once it is read. */
export async function readAgain(machine: MachineId): Promise<void> {
	await Promise.all([...(rereads.get(machine) ?? [])].map((again) => again()));
}

/** The sessions and projects of the Pi on `machine`: read when first shown, and on each return to the page. */
export function useRemoteList(root: WorkspaceId, machine: MachineId): RemoteList {
	const hold = useHeld(RemoteSessions, { workspace: root, machine }, []);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const list = useSyncExternalStore(subscribe, () => lists.get(machine) ?? NONE);
	const read = async () => {
		if (held === undefined) return;
		const result = await action.overlap((ctx) => held.plain.list({}, ctx));
		const was = lists.get(machine) ?? NONE;
		// A read that failed keeps the list shown before.
		if (result.kind === "failed") keep(machine, { ...was, error: result.error });
		if (result.kind !== "done") return;
		if (result.value.why === undefined) keep(machine, { answer: result.value });
		else keep(machine, { ...was, error: result.value.why });
	};
	const latest = useRef(read);
	latest.current = read;
	// The other Pi tells nobody of its changes: read again while something works there, and on each return to the page.
	const working = list.answer?.sessions.some(({ status }) => status === "working") ?? false;
	useEffect(() => {
		if (!working) return;
		const timer = setInterval(() => {
			if (document.visibilityState === "visible") void latest.current();
		}, WORKING_MS);
		return () => clearInterval(timer);
	}, [working]);
	useEffect(() => {
		if (held === undefined) return;
		const again = () => latest.current();
		void again();
		const asked = rereads.get(machine) ?? new Set();
		rereads.set(machine, asked.add(again));
		window.addEventListener("focus", again);
		return () => {
			asked.delete(again);
			window.removeEventListener("focus", again);
		};
	}, [held, machine]);
	return hold.kind === "failed" ? { ...list, error: hold.error } : list;
}
