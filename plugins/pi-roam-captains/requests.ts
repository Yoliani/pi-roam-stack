// The sessions waiting for this person's answer, from their Inbox: read again whenever its revision changes.

import {
	type JsonValue,
	type MessageData,
	type RequestId,
	RequestInbox,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";

/** An open request: its id and its words, if it has any. */
export type OpenRequest = { readonly request: RequestId; readonly words: string | MessageData | undefined };

/** What each session asks for, the newest first; a session that asks nothing is not there. */
export type Asked = ReadonlyMap<WorkspaceId, readonly OpenRequest[]>;

const REVISION = ["revision"] as const;
const NONE: Asked = new Map();
/** The Inbox page read: more open requests than this are the Inbox's to show. */
const LIMIT = 50;

export function useAsked(): Asked {
	const hold = useHeld(RequestInbox, {}, REVISION);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const { overlap } = useAction(held);
	const [asked, setAsked] = useState(NONE);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new revision is what asks for another read
	useEffect(() => {
		if (held === undefined) return;
		let current = true;
		void overlap((ctx) => held.plain.actionablePage({ limit: LIMIT }, ctx)).then((reply) => {
			if (!current || reply.kind !== "done") return;
			const next = new Map<WorkspaceId, OpenRequest[]>();
			for (const { request, conversation, title, input } of reply.value.rows) {
				if (conversation === undefined) continue;
				const asks = next.get(conversation.session) ?? [];
				next.set(conversation.session, [...asks, { request, words: title ?? questionIn(input) }]);
			}
			setAsked(next);
		});
		return () => {
			current = false;
		};
	}, [held, revision, overlap]);
	return asked;
}

/** The words of an agent's question (`Question`'s input); another request type's input has none. */
function questionIn(input: JsonValue): string | undefined {
	const question = typeof input === "object" && input !== null && "question" in input ? input.question : undefined;
	return typeof question === "string" ? question : undefined;
}
