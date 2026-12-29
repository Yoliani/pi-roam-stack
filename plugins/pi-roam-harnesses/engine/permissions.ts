// How much the harness of a chat may do without asking: chosen by people on the page, one level for a chat or a subagent,
// read by the session's worker before each turn. No tool, no agent and no harness reaches the methods that change it: they
// are given to signed-in people alone.
//
// It is kept on the server, so a turn never starts before it is known. A choice on New is kept by person and harness with
// its time, as there is no chat yet: a chat takes the one that stood when it was made.

import { arr, bool, method, nul, obj, Server, SessionId, str, union, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { HARNESS_ID_MAX, type HarnessId } from "../harnesses.ts";
import { Level } from "../levels.ts";
import { harnessesPlugin } from "../plugin.ts";
import { HarnessProviderId } from "./contract.ts";

const Name = str<HarnessId>({ max: HARNESS_ID_MAX });
const LevelOrNone = union([nul(), Level]);

/** The level of one chat, for the people let in on its session; `set` for those who may configure its agents. */
export const ChatPermission = harnessesPlugin.remote("chat-permission", {
	version: 1,
	params: { session: SessionId, conversation: ConversationKey, provider: HarnessProviderId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {
		/** What a person chose here, or its first turn found; `null`: none yet. */
		level: LevelOrNone,
		/** The most it may have: its parent chat's; `null`: no parent says. */
		most: LevelOrNone,
		/** What it would have with each harness while `level` is `null`. */
		found: arr(obj({ harness: Name, level: Level })),
	},
	methods: { set: method(obj({ level: Level })) },
	ticks: { read: { gives: ["level", "most", "found"] }, configure: { gives: ["set"] } },
});

/** What new chats of `harness` start with for the person who asks, and their choice of it on New. */
export const NewPermission = harnessesPlugin.remote("new-permission", {
	version: 1,
	params: { workspace: WorkspaceId, harness: Name, provider: HarnessProviderId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { level: Level },
	methods: { set: method(obj({ level: Level })) },
	ticks: { pick: { gives: ["set"] } },
});

/** For the session's own worker: a chat's level as it is now, told as it changes; `null`: nobody chose or found one yet. */
export const LevelNow = harnessesPlugin.remote("level-now", {
	version: 1,
	params: { session: SessionId, conversation: ConversationKey },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { level: LevelOrNone },
	ticks: { read: { gives: ["level"] } },
});

/** For the sessions' own workers: how much a turn may do. */
export const TurnPermission = harnessesPlugin.remote("turn-permission", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		of: method(
			obj({
				conversation: ConversationKey,
				harness: Name,
				/** Who wrote the message a new chat starts with; `""`: no person, or it isn't at its start. */
				person: str(),
				/** The harness worked here before. */
				hasWorked: bool(),
				/** The chat this one was branched off, where it was. */
				branchOf: union([nul(), ConversationKey]),
				/** The chat this one was started from, and the harness that works or worked there; none: Pi. */
				parent: union([nul(), obj({ conversation: ConversationKey, harness: union([nul(), Name]) })]),
			}),
			obj({ level: Level }),
		),
	},
});
