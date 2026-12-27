// What a machine's Pi has, as the page last read it: the sidebar's rows and the panel's title and project share it.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { type RemoteAnswer, RemoteSessions } from "./remote.ts";

/** A machine's Pi as read: its last good answer (none yet: still reading, or never read) and why the last read failed. */
type RemoteList = { readonly answer?: RemoteAnswer; readonly error?: string | undefined };

let lists: ReadonlyMap<MachineId, RemoteList> = new Map();
const readers = new Set<() => void>();
const NONE: RemoteList = {};
/** How often a list with a session at work is read again. */
const WORKING_MS = 20_000;

function subscribe(reader: () => void): () => void {
	readers.add(reader);
	return () => readers.delete(reader);
}

function keep(machine: MachineId, list: RemoteList): void {
	lists = new Map(lists).set(machine, list);
	for (const reader of readers) reader();
}

/** What every machine's Pi has, as far as it was read. */
export const useRemoteLists = (): ReadonlyMap<MachineId, RemoteList> => useSyncExternalStore(subscribe, () => lists);

/** The read under way of each list, for everything that shows it: whether it was answered. */
const reading = new Map<MachineId, Promise<boolean>>();

/** Who reads each list again when asked (`readAgain`). */
const rereads = new Map<MachineId, Set<() => Promise<void>>>();

/** Reads the list of `machine` again, where one shows: something was just made there. Resolves once it is read. */
export async function readAgain(machine: MachineId): Promise<void> {
	// One of them is enough: they show the same list.
	const [again] = rereads.get(machine) ?? [];
	await again?.();
}

/** The sessions and projects of the Pi on `machine`: read when first shown, and on each return to the page. */
export function useRemoteList(root: WorkspaceId, machine: MachineId): RemoteList {
	const hold = useHeld(RemoteSessions, { workspace: root, machine }, []);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const action = useAction(held);
	const list = useSyncExternalStore(subscribe, () => lists.get(machine) ?? NONE);
	const read = async (anew = false) => {
		if (held === undefined) return;
		for (let out = reading.get(machine); out !== undefined && !anew; out = reading.get(machine))
			// Another's connection may have ended with its read: then this one reads itself.
			if (await out) return;
		// Never read on this page: what it had last shows at once, whether it answers now or not.
		if (!lists.has(machine))
			void action
				.overlap((ctx) => held.plain.last({}, ctx))
				.then((result) => {
					const now = lists.get(machine);
					if (result.kind === "done" && result.value !== null && now?.answer === undefined)
						keep(machine, { ...now, answer: result.value });
				});
		const mine = action.overlap((ctx) => held.plain.list({}, ctx));
		const answered = mine.then(({ kind }) => kind === "done");
		reading.set(machine, answered);
		const result = await mine;
		// A later read, asked for because this one may be too old, says it.
		if (reading.get(machine) !== answered) return;
		reading.delete(machine);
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
		const anew = () => latest.current(true);
		const asked = rereads.get(machine) ?? new Set();
		rereads.set(machine, asked.add(anew));
		window.addEventListener("focus", again);
		return () => {
			asked.delete(anew);
			window.removeEventListener("focus", again);
		};
	}, [held, machine]);
	return hold.kind === "failed" ? { ...list, error: hold.error } : list;
}

/** Keeps `machine`'s Pi read while it is drawn; draws nothing. */
export function Reads({ root, machine }: { readonly root: WorkspaceId; readonly machine: MachineId }) {
	useRemoteList(root, machine);
	return null;
}

type MachineRow = { readonly machine: MachineId; readonly name: string; readonly status: string };
export const isAway = ({ machine, status }: MachineRow, lists: ReadonlyMap<MachineId, RemoteList>): boolean =>
	status === "unavailable" || lists.get(machine)?.error !== undefined;

/** The other machines' Pis as far as they were read, but for this one, of `roots`, reached another way. */
export function otherPis(
	machines: readonly MachineRow[],
	here: MachineId | undefined,
	lists: ReadonlyMap<MachineId, RemoteList>,
	roots: readonly string[],
) {
	const seen = new Set(roots);
	return machines.flatMap((row) => {
		const answer = row.machine === here ? undefined : lists.get(row.machine)?.answer;
		if (answer === undefined || (answer.root !== undefined && seen.has(answer.root))) return [];
		if (answer.root !== undefined) seen.add(answer.root);
		return [{ machine: row.machine, name: row.name, offline: isAway(row, lists), answer }];
	});
}

/** Forgets what this page read, as a reload does. */
export function forgetLists(): void {
	lists = new Map();
	reading.clear();
	for (const reader of readers) reader();
}
