// The sessions waiting for this person's answer, from their Inbox: read again whenever its revision changes.

import {
	type JsonValue,
	type MessageData,
	type RequestId,
	RequestInbox,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useState } from "react";

/** An open request: its id and its words, if it has any. */
export type OpenRequest = { readonly request: RequestId; readonly words: string | MessageData | undefined };

/** What each session asks for, the newest first; a session that asks nothing is not there. */
export type Asked = ReadonlyMap<WorkspaceId, readonly OpenRequest[]>;

const REVISION = ["revision"] as const;
const NONE: Asked = new Map();
/** The most the Inbox gives at once. */
const LIMIT = 100;

/** Who asks, whether that could not be read (then `asked` is the last that was), and another try. */
type AskedNow = { readonly asked: Asked; readonly failed: boolean; readonly retry: () => void };

export function useAsked(): AskedNow {
	const hold = useHeld(RequestInbox, {}, REVISION);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const { overlap } = useAction(held);
	const [asked, setAsked] = useState(NONE);
	const [failed, setFailed] = useState(false);
	const [tries, setTries] = useState(0);
	const retry = useCallback(() => setTries((before) => before + 1), []);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new revision, and a retry, is what asks for another read
	useEffect(() => {
		if (held === undefined) return;
		let current = true;
		void overlap(async (ctx) => {
			const next = new Map<WorkspaceId, OpenRequest[]>();
			let after: RequestId | undefined;
			do {
				const page = await held.plain.actionablePage(
					{ limit: LIMIT, ...(after === undefined ? {} : { after }) },
					ctx,
				);
				for (const { request, conversation, title, input } of page.rows) {
					if (conversation === undefined) continue;
					const asks = next.get(conversation.session) ?? [];
					next.set(conversation.session, [...asks, { request, words: title ?? questionIn(input) }]);
				}
				after = page.next;
			} while (current && after !== undefined);
			return next;
		}).then((reply) => {
			if (!current) return;
			setFailed(reply.kind === "failed");
			if (reply.kind === "done") setAsked(reply.value);
		});
		return () => {
			current = false;
		};
	}, [held, revision, overlap, tries]);
	return { asked, failed, retry };
}

/** The words of an agent's question (`Question`'s input); another request type's input has none. */
function questionIn(input: JsonValue): string | undefined {
	const question = typeof input === "object" && input !== null && "question" in input ? input.question : undefined;
	return typeof question === "string" ? question : undefined;
}
