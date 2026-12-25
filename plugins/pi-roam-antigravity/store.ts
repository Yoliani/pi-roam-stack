// The conversations' store: one row per conversation, keyed by the thing's id. Server code of this plugin only: it
// checks no caller.

import {
	arr,
	eq,
	type FacetHost,
	int,
	json,
	map,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	str,
} from "@earendil-works/pi-roam/v1";
import { ConversationId, Entry, Setting } from "./contract.ts";
import { antigravityPlugin } from "./plugin.ts";

/** What is stored of a conversation (`Saved` in `agy/run.ts`). */
export const SavedConversation = obj({
	folder: str(),
	session: str(),
	turn: int(),
	error: str(),
	entries: arr(Entry),
	settings: arr(Setting),
	chosen: map(str()),
});

export const ConversationStore = antigravityPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		rows: queries(SavedConversation, { one: obj({ conversation: ConversationId }) }),
		/** Writes a new conversation's row. */
		start: method(obj({ conversation: ConversationId, saved: SavedConversation })),
		/** Replaces a conversation's row; nothing once it is gone. */
		save: method(obj({ conversation: ConversationId, saved: SavedConversation })),
		/** Removes a conversation's row. Safe to repeat. */
		clear: method(obj({ conversation: ConversationId })),
	},
});

const Rows = antigravityPlugin.table("conversations", {
	version: 1,
	columns: { conversation: ConversationId, saved: json(SavedConversation, { version: 1 }) },
	key: ["conversation"],
});

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ConversationStore, (_params, self) => {
		const rows = self.table(Rows);
		return {
			rows: self.queries(
				rows,
				{ map: ({ saved }) => saved, reads: ["saved"] },
				{
					one: ({ conversation }: { conversation: ConversationId }) =>
						query(Rows).where((row) => eq(row.conversation, conversation)),
				},
			),
			start: ({ conversation, saved }, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, { conversation, saved });
					return null;
				}, ctx),
			save: ({ conversation, saved }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(rows, { conversation })) !== undefined) tx.update(rows, { conversation }, { saved });
					return null;
				}, ctx),
			clear: ({ conversation }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { conversation });
					return null;
				}, ctx),
		};
	});
}
