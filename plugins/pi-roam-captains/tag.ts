// A captain tagged with `@` in a chat that isn't its own: what a message names it by, what the captain and that chat are
// given, and the two ways between them. `tagging.ts` decides on the server, `tag-worker.ts` works in each session.
// The way a tag travels, and what the chat's own agent is told of it, follow Bots by Igor Warzocha (MIT License, see README.md).

import {
	int,
	method,
	obj,
	oneOf,
	Server,
	Session,
	SessionId,
	type Static,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { defineMentionType } from "@earendil-works/pi-roam/v1/mentions";
import { captainsPlugin } from "./plugin.ts";

/** A captain named in a message: its place, which stays when it gets a new chat. */
export const CaptainMention = defineMentionType(captainsPlugin.id("captain"), obj({ captain: WorkspaceId }));

/** What a captain gets of a tag, as its own chat keeps and draws it. */
export const FromChat = captainsPlugin.entry<{
	chat: SessionId;
	/** The entry that tags it there. */
	tag: number;
	name: string;
	who: string;
	said: string;
}>("from-chat");

/** A captain's answer in a chat it was tagged in, with its face as it was then. */
export const CaptainPost = captainsPlugin.entry<{ captain: WorkspaceId; face: string; text: string }>("post");

/** Why no answer of a tagged captain stands there: the writer may not tag it, it is archived, or its run ended without one. */
export const Unheard = oneOf("may", "away", "open");
export type Unheard = Static<typeof Unheard>;

/** What people read there then; no agent does. */
export const TagNote = captainsPlugin.entry<{ captain: WorkspaceId; name: string; why: Unheard }>("tag-note");

/** The server, for a session's own worker: entry `entry` of its main conversation tags a captain. */
export const Tags = captainsPlugin.remote("tags", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: {},
	methods: { tagged: method(obj({ entry: int({ min: 1 }) })) },
});

/** A session's worker, for the server alone: writes into its main conversation, each `request` once, and starts no run. */
export const TaggedChat = captainsPlugin.remote("tagged-chat", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: {
		post: method(
			obj({ captain: WorkspaceId, session: SessionId, name: str(), face: str(), text: str(), request: str() }),
		),
		note: method(obj({ captain: WorkspaceId, name: str(), why: Unheard, request: str() })),
	},
});
