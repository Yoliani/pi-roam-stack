// The sessions waiting for this person's answer, from their Inbox: one reader on the page, for every row.

import { type JsonValue, type MessageData, RequestInbox, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { PageConnection, useAction, useHeld, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useSyncExternalStore } from "react";

/** What a session asks, in its request's words if it has any. */
type Question = { readonly words: string | MessageData | undefined };

const REVISION = ["revision"] as const;
/** How many open requests are read at once, and in how many reads at most. */
const LIMIT = 50;
const PAGES = 40;

let asked: ReadonlyMap<WorkspaceId, Question> = new Map();
/** Whether `asked` is all there is: not read yet, or that it can't be read. */
let told: "reading" | "all" | "unknown" = "reading";
/** How long the first read may take before nobody counts on it, in ms. */
const PATIENCE = 5_000;
const readers = new Set<() => void>();

function subscribe(reader: () => void): () => void {
	readers.add(reader);
	return () => readers.delete(reader);
}

function tell(next: ReadonlyMap<WorkspaceId, Question>, how: typeof told): void {
	asked = next;
	told = how;
	// Another function for each answer, so that who asks by it asks again.
	asker = (session) => asksOf(session);
	for (const reader of readers) reader();
}

/** What `session` waits for this person to answer; `undefined`: nothing. */
export function useQuestion(session: WorkspaceId): Question | undefined {
	return useSyncExternalStore(subscribe, () => asked.get(session));
}

/** Whether `session` waits for this person's answer; `undefined`: that can't be told now. */
export const asksOf = (session: WorkspaceId): boolean | undefined =>
	asked.has(session) || (told === "unknown" ? undefined : false);
let asker = (session: WorkspaceId) => asksOf(session);

/** `asksOf`, another function whenever what it answers may have changed. */
export const useAsks = (): typeof asksOf => useSyncExternalStore(subscribe, () => asker);
/** What it answers for one session; `undefined` for none. */
export const useAsksOf = (session: WorkspaceId | undefined): boolean | undefined =>
	useSyncExternalStore(subscribe, () => (session === undefined ? undefined : asksOf(session)));

/** Every session waiting for this person. */
export function useAsking(): ReadonlyMap<WorkspaceId, Question> {
	return useSyncExternalStore(subscribe, () => asked);
}

/** Reads the Inbox whenever it changes or the page is connected again; draws nothing. */
export function AskedHold() {
	const hold = useHeld(RequestInbox, {}, REVISION);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const refused = hold.kind === "unavailable" || hold.kind === "failed";
	const connection = useRegistry(PageConnection);
	const connected = connection === undefined || connection === "connected";
	const { overlap } = useAction(held);
	useEffect(() => {
		const timer = setTimeout(() => told === "reading" && tell(asked, "unknown"), PATIENCE);
		return () => clearTimeout(timer);
	}, []);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new revision is what asks for another read
	useEffect(() => {
		if (refused) return tell(new Map(), "unknown");
		if (held === undefined || !connected) return;
		let current = true;
		const read = () =>
			overlap(async (ctx) => {
				let page = await held.plain.actionablePage({ limit: LIMIT }, ctx);
				const rows = [...page.rows];
				for (let pages = 1; page.next !== undefined && pages < PAGES && current; pages++) {
					page = await held.plain.actionablePage({ limit: LIMIT, after: page.next }, ctx);
					rows.push(...page.rows);
				}
				return { rows, all: page.next === undefined };
			});
		void (async () => {
			let reply = await read();
			if (current && reply.kind === "failed") reply = await read();
			if (!current) return;
			// Refused twice: no question rather than one that may be answered already. The Inbox still has them.
			if (reply.kind === "failed") return tell(new Map(), "unknown");
			if (reply.kind !== "done") return;
			const next = new Map<WorkspaceId, Question>();
			for (const { conversation, workspace, title, input } of reply.value.rows) {
				// One that no conversation raised is of the place it stands in.
				const session = (conversation?.session ?? workspace) as WorkspaceId;
				if (!next.has(session)) next.set(session, { words: title ?? questionIn(input) });
			}
			tell(next, reply.value.all ? "all" : "unknown");
		})();
		return () => {
			current = false;
		};
	}, [held, refused, revision, connected, overlap]);
	return null;
}

/** The words of an agent's question; another request type's input has none. */
function questionIn(input: JsonValue): string | undefined {
	const question = typeof input === "object" && input !== null && "question" in input ? input.question : undefined;
	return typeof question === "string" ? question : undefined;
}
