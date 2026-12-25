// The conversations' store: one row per conversation, keyed by the thing's id. Server code of this plugin only: it
// checks no caller.

import {
	arr,
	eq,
	evolveTable,
	type FacetHost,
	int,
	json,
	lit,
	map,
	method,
	obj,
	opt,
	type PiRoamPrincipal,
	queries,
	query,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { ConversationId, Entry, HarnessName, Setting } from "./contract.ts";
import { harnessesPlugin } from "./plugin.ts";

/**
 * One line as versions 1 and 2 stored it: a tool call had no `tool` (what it does) nor `input` (what it was asked),
 * and its status was ACP's own word. Kept apart from `Entry` so those versions' definitions never change.
 */
export const EntryV2 = union([
	obj({ kind: lit("user"), text: str() }),
	obj({ kind: lit("agent"), text: str() }),
	obj({ kind: lit("thought"), text: str() }),
	obj({ kind: lit("tool"), call: str(), title: str(), status: str(), output: str() }),
	obj({ kind: lit("notice"), text: str() }),
]);

/** As version 1 stored it: always on This device. */
export const SavedV1 = obj({
	harness: HarnessName,
	folder: str(),
	session: str(),
	turn: int(),
	error: str(),
	entries: arr(EntryV2),
	settings: arr(Setting),
	chosen: map(str()),
});

/** As version 2 stored it: a conversation may name another machine; its lines are still `EntryV2`. */
export const SavedV2 = obj({
	harness: HarnessName,
	machine: opt(str()),
	folder: str(),
	session: str(),
	turn: int(),
	error: str(),
	entries: arr(EntryV2),
	settings: arr(Setting),
	chosen: map(str()),
});

/** What is stored of a conversation now (`Saved` in `acp/run.ts`). */
export const SavedConversation = obj({
	harness: HarnessName,
	machine: opt(str()),
	folder: str(),
	session: str(),
	turn: int(),
	error: str(),
	entries: arr(Entry),
	settings: arr(Setting),
	chosen: map(str()),
});

export const ConversationStore = harnessesPlugin.local("store", {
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

/** Version 1, released: never edited, older stores migrate from it. */
export const RowsV1 = harnessesPlugin.table("conversations", {
	version: 1,
	columns: { conversation: ConversationId, saved: json(SavedV1, { version: 1 }) },
	key: ["conversation"],
});

/** Version 2: a conversation may name another machine; without one it stays on This device. */
export const RowsV2 = evolveTable(RowsV1, (t) =>
	t.json("saved", json(SavedV2, { version: 2, migrate: (old) => old as Static<typeof SavedV1> })),
);

/** Version 3: a tool call says what it does (`tool`) and what it was asked (`input`); version 2's lines read as they are. */
const Rows = evolveTable(RowsV2, (t) =>
	t.json("saved", json(SavedConversation, { version: 3, migrate: (old) => old as Static<typeof SavedV2> })),
);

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
