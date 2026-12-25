// The sessions waiting for this person's answer, from their Inbox: one reader on the page, for every row.

import { type JsonValue, type MessageData, RequestInbox, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useSyncExternalStore } from "react";

/** What a session asks, in its request's words if it has any. */
type Question = { readonly words: string | MessageData | undefined };

const REVISION = ["revision"] as const;
/** The Inbox page read: more open requests than this are the Inbox's to show. */
const LIMIT = 50;

let asked: ReadonlyMap<WorkspaceId, Question> = new Map();
const readers = new Set<() => void>();

function subscribe(reader: () => void): () => void {
	readers.add(reader);
	return () => readers.delete(reader);
}

/** What `session` waits for this person to answer; `undefined`: nothing. */
export function useQuestion(session: WorkspaceId): Question | undefined {
	return useSyncExternalStore(subscribe, () => asked.get(session));
}

/** Every session waiting for this person. */
export function useAsking(): ReadonlyMap<WorkspaceId, Question> {
	return useSyncExternalStore(subscribe, () => asked);
}

/** Reads the Inbox whenever it changes; draws nothing. */
export function AskedHold() {
	const hold = useHeld(RequestInbox, {}, REVISION);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const { overlap } = useAction(held);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new revision is what asks for another read
	useEffect(() => {
		if (held === undefined) return;
		let current = true;
		void overlap((ctx) => held.plain.actionablePage({ limit: LIMIT }, ctx)).then((reply) => {
			if (!current || reply.kind !== "done") return;
			const next = new Map<WorkspaceId, Question>();
			for (const { conversation, title, input } of reply.value.rows)
				if (conversation !== undefined && !next.has(conversation.session))
					next.set(conversation.session, { words: title ?? questionIn(input) });
			asked = next;
			for (const reader of readers) reader();
		});
		return () => {
			current = false;
		};
	}, [held, revision, overlap]);
	return null;
}

/** The words of an agent's question; another request type's input has none. */
function questionIn(input: JsonValue): string | undefined {
	const question = typeof input === "object" && input !== null && "question" in input ? input.question : undefined;
	return typeof question === "string" ? question : undefined;
}
