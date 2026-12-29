// A harness's own subagents, as people see them beside Pi's: a list for each chat, and what each one did. The harness
// leads them; here they are read, and stopped where it can stop one alone. What one did is told only to who has it open.

import { arr, bool, int, method, obj, oneOf, Session, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { Entry } from "../contract.ts";
import { harnessesPlugin } from "../plugin.ts";

/** `unknown`: the harness can't tell any more. */
export const OwnState = oneOf("running", "waits", "done", "failed", "stopped", "unknown");
export type OwnState = Static<typeof OwnState>;

export const OwnAgent = obj({
	/** Ours, counted in its chat. */
	id: str({ max: 20 }),
	/** The one it is under, by ours; `""`: the chat's harness itself. */
	parent: str({ max: 20 }),
	/** `""`: the harness gave none. */
	name: str(),
	about: str(),
	model: str(),
	effort: str(),
	state: OwnState,
	/** Why it failed or was ended, where that is known. */
	error: str(),
	/** When it began to work last, and when it ended; 0: it works. */
	since: int({ min: 0 }),
	until: int({ min: 0 }),
	/** Whether the harness can stop it alone. */
	canStop: bool(),
});
export type OwnAgent = Static<typeof OwnAgent>;

export const OwnEntry = obj({ n: int({ min: 0 }), entry: Entry });
export type OwnEntry = Static<typeof OwnEntry>;

const Chat = { session: SessionId, conversation: ConversationKey };

/** The subagents of the harness a chat works on. */
export const HarnessOwn = harnessesPlugin.remote("own-agents", {
	version: 1,
	params: Chat,
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: { agents: arr(OwnAgent) },
	ticks: { read: { gives: ["agents"] } },
});

/** What one of them did: the newest of it. */
export const HarnessOwnSteps = harnessesPlugin.remote("own-steps", {
	version: 1,
	params: { ...Chat, agent: str({ max: 20 }) },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: { entries: arr(OwnEntry) },
	methods: {
		/** Stops this one alone, where its harness can; what it did stays. */
		halt: method(),
	},
	ticks: { read: { gives: ["entries"] }, stop: { gives: ["halt"] } },
});

/** The kind of a step that says a subagent of its own was started; its `file` is the chat and that one's id. */
export const OWN_KIND = "own-agent";

export const isAtWork = ({ state }: { readonly state: OwnState }): boolean => state === "running" || state === "waits";

/** The kind of a step of ours, which says that something written meanwhile reached the harness. */
export const CAME_KIND = "message-came";
