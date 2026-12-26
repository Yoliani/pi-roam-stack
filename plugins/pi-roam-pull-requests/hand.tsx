// Handing the session's agent work on its pull request: a button that writes it in the chat's composer, for the person
// to read, change and send. Nothing is sent by itself.
//
// The composer gives its parts a way to write in it (`ComposerParts`): one that draws nothing keeps it for the tab.

import { Button } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useSyncExternalStore } from "react";
import { messages } from "./messages.ts";

/** Whose composer: a session has one per conversation on screen. */
export type Chat = { readonly session: SessionId; readonly conversation: ConversationKey };

type Insert = ComposerButtonProps["insert"];
const composers = new Map<string, Insert>();
const readers = new Set<() => void>();
const keyOf = ({ session, conversation }: Chat) => `${session}/${conversation}`;

function subscribe(reader: () => void): () => void {
	readers.add(reader);
	return () => readers.delete(reader);
}

/** In every composer: keeps its way in while it shows; draws nothing. */
export function ComposerReach({ where: { session, conversation }, insert }: ComposerButtonProps) {
	useEffect(() => {
		if (session === undefined || conversation === undefined) return;
		const key = keyOf({ session, conversation });
		composers.set(key, insert);
		for (const reader of readers) reader();
		return () => {
			if (composers.get(key) !== insert) return;
			composers.delete(key);
			for (const reader of readers) reader();
		};
	}, [session, conversation, insert]);
	return null;
}

/** Writes `words` in the chat's composer; nothing while no composer of it shows. */
export function Hand({ chat, words }: { readonly chat: Chat; readonly words: string }) {
	const { t } = useMessages(messages);
	const insert = useSyncExternalStore(subscribe, () => composers.get(keyOf(chat)));
	if (insert === undefined) return null;
	return (
		<Button data-pull-hand="" density="compact" hierarchy="secondary" onClick={() => insert(words)}>
			{t("askAgent")}
		</Button>
	);
}
