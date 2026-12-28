// The harness conversation kind (`edgardo.harnesses.conversation`): one conversation with another coding agent's own
// loop (Claude Code, Codex, OpenCode, Antigravity: `harnesses.ts`), run by the installed program over the Agent
// Client Protocol in a folder on This device. The harness keeps its loop, its tools and its sign-in; this kind shows
// what it does and carries people's prompts and answers. Data only: every facet imports it.
//
// Whoever drives one makes a program edit files and run commands on This device, so each call that does also needs
// Use (people) or Work (agents) of This device (`server.ts`). Only people approve a tool call or change its settings.

import {
	arr,
	bool,
	editor,
	type IdOf,
	int,
	lit,
	method,
	obj,
	oneOf,
	opt,
	participant,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { CONVERSATION_IDS } from "./harnesses.ts";
import { messages } from "./messages.ts";
import { harnessesPlugin } from "./plugin.ts";

/** The longest prompt, in UTF-16 code units. */
export const PROMPT_MAX = 200_000;

/** The longest folder path. */
export const FOLDER_MAX = 4_096;

/** Which harness a conversation runs. */
export const HarnessName = oneOf(...CONVERSATION_IDS);

/**
 * What a tool call does, in our words (ACP's `kind`): every harness's calls read alike, as they do in a terminal. `other`
 * covers what a harness doesn't name and what version 1 stored.
 */
export const TOOL_KINDS = ["read", "edit", "delete", "move", "search", "execute", "think", "fetch", "other"] as const;
export const ToolKind = oneOf(...TOOL_KINDS);
export type ToolKind = (typeof TOOL_KINDS)[number];

/**
 * One line of a conversation, in the order it came. A tool call carries what every harness's ACP update has (its title,
 * its state, its output) and, when the harness names it, what it does and what it was asked (`tool`, `input`); version 1
 * stored neither, and its statuses are ACP's own words (`in_progress`, `completed`, `failed`).
 */
export const Entry = union([
	obj({ kind: lit("user"), text: str() }),
	obj({ kind: lit("agent"), text: str() }),
	obj({ kind: lit("thought"), text: str() }),
	obj({
		kind: lit("tool"),
		call: str(),
		title: str(),
		tool: opt(ToolKind),
		/** `pending`, `running`, `done`, `error` or `cancelled`, cut with its turn (ACP's `in_progress`, `completed` and `failed` in version 1). */
		status: str(),
		output: str(),
		input: opt(str()),
	}),
	obj({ kind: lit("notice"), text: str() }),
]);
export type Entry = Static<typeof Entry>;

/**
 * What the conversation does: nothing (`idle`), its harness starting, a turn running, or a turn stopped at a question
 * only a person may answer (`waiting`).
 */
export const Status = oneOf("idle", "starting", "working", "waiting");
export type Status = Static<typeof Status>;

/** An answer a question offers; `allows`: it lets the tool call run. */
export const PermissionOption = obj({ id: str(), name: str(), allows: bool() });

/** A tool call the harness asks about: its title and everything it said it would do. */
export const Permission = obj({ id: str(), title: str(), detail: str(), options: arr(PermissionOption) });
export type Permission = Static<typeof Permission>;

/** A setting as the harness offers it (its model, effort, mode), with the values it takes. */
export const Setting = obj({
	id: str(),
	name: str(),
	value: str(),
	options: arr(obj({ value: str(), name: str() })),
});
export type Setting = Static<typeof Setting>;

/** A conversation as it is now. */
export const Conversation = obj({
	harness: HarnessName,
	/** The machine it works on; `""`: This device. */
	machine: str(),
	folder: str(),
	status: Status,
	/** How many turns were started: a caller waits for the end of its own. */
	turn: int(),
	/** Why the last turn failed; `""`: it didn't. */
	error: str(),
	entries: arr(Entry),
	permissions: arr(Permission),
	/** Empty until its harness first started. */
	settings: arr(Setting),
});
export type Conversation = Static<typeof Conversation>;

/** The kind's one view. */
export const ConversationView = harnessesPlugin.view("conversation");

export const ConversationKind = harnessesPlugin.thing("conversation", {
	version: 1,
	make: { atLeast: editor },
	state: { conversation: Conversation },
	methods: {
		/** Starts a turn; answers its number at once. Refused while one runs. */
		prompt: method(obj({ text: str({ min: 1, max: PROMPT_MAX }) }), obj({ turn: int() })),
		/** Stops the running turn. */
		stop: method(),
		/** Answers a question with one of its options. */
		answer: method(obj({ permission: str({ max: 200 }), option: str({ max: 200 }) })),
		/** Sets one of `settings`. */
		configure: method(obj({ id: str({ max: 200 }), value: str({ max: 200 }) })),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["conversation"], atLeast: viewer },
		write: { label: messages.message("tickWrite"), gives: ["read", "prompt", "stop"], atLeast: participant },
		// People's alone: an agent never approves what another agent asks, nor loosens its mode.
		approve: {
			label: messages.message("tickApprove"),
			for: "people",
			gives: ["read", "answer", "configure"],
			atLeast: participant,
		},
	},
	/**
	 * The harness, the machine it runs on (This device when absent), the folder it works in (a full path there, `~` the
	 * home folder) and the model it starts with (the harness's
	 * own when absent).
	 */
	input: obj({
		harness: HarnessName,
		machine: opt(MachineId),
		folder: str({ min: 1, max: FOLDER_MAX }),
		model: opt(str({ min: 1, max: 200 })),
	}),
});

/** A conversation's id: a thing of `ConversationKind`. */
export type ConversationId = IdOf<typeof ConversationKind>;
export const ConversationId = str<ConversationId>();
