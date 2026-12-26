// The plugin's two kinds. The model provider (`edgardo.antigravity.provider`): Antigravity's models in Pi's model picker.
//
// The Antigravity conversation kind (`edgardo.antigravity.conversation`): one conversation with Google's own agent,
// run by the installed `agy` in a folder on This device. Antigravity keeps its loop, its tools and its sign-in; this
// kind shows what it does and carries people's prompts and answers. Data only: every facet imports it.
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
import { ModelProvider, type ProviderTypeId } from "@earendil-works/pi-roam/v1/providers";
import { messages } from "./messages.ts";
import { antigravityPlugin } from "./plugin.ts";

/** The longest prompt, in UTF-16 code units. */
export const PROMPT_MAX = 200_000;

/** The longest folder path. */
export const FOLDER_MAX = 4_096;

/** One line of a conversation, in the order it came. */
export const Entry = union([
	obj({ kind: lit("user"), text: str() }),
	obj({ kind: lit("agent"), text: str() }),
	obj({ kind: lit("thought"), text: str() }),
	obj({ kind: lit("tool"), call: str(), title: str(), status: str(), output: str() }),
	obj({ kind: lit("notice"), text: str() }),
]);
export type Entry = Static<typeof Entry>;

/**
 * What the conversation does: nothing (`idle`), its `agy` starting, a turn running, or a turn stopped at a question
 * only a person may answer (`waiting`).
 */
export const Status = oneOf("idle", "starting", "working", "waiting");
export type Status = Static<typeof Status>;

/** An answer a question offers; `allows`: it lets the tool call run. */
export const PermissionOption = obj({ id: str(), name: str(), allows: bool() });

/** A tool call Antigravity asks about: its title and everything it said it would do. */
export const Permission = obj({ id: str(), title: str(), detail: str(), options: arr(PermissionOption) });
export type Permission = Static<typeof Permission>;

/** A setting as Antigravity offers it (its model, thinking level, mode), with the values it takes. */
export const Setting = obj({
	id: str(),
	name: str(),
	value: str(),
	options: arr(obj({ value: str(), name: str() })),
});
export type Setting = Static<typeof Setting>;

/** A conversation as it is now. */
export const Conversation = obj({
	folder: str(),
	status: Status,
	/** How many turns were started: a caller waits for the end of its own. */
	turn: int(),
	/** Why the last turn failed; `""`: it didn't. */
	error: str(),
	entries: arr(Entry),
	permissions: arr(Permission),
	/** Empty until its `agy` first started. */
	settings: arr(Setting),
});
export type Conversation = Static<typeof Conversation>;

/** The kind's one view. */
export const ConversationView = antigravityPlugin.view("conversation");

export const ConversationKind = antigravityPlugin.thing("conversation", {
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
	/** The folder it works in (a full path on This device, `~` the home folder) and the model it starts with (Antigravity's own when absent). */
	input: obj({ folder: str({ min: 1, max: FOLDER_MAX }), model: opt(str({ min: 1, max: 200 })) }),
});

/** A conversation's id: a thing of `ConversationKind`. */
export type ConversationId = IdOf<typeof ConversationKind>;
export const ConversationId = str<ConversationId>();

/** The pi-ai provider id of Antigravity's models, and the API their requests go through (`agy/provider.ts`). */
export const ANTIGRAVITY_PROVIDER = "antigravity" as ProviderTypeId;
export const ANTIGRAVITY_API = "antigravity-acp";

/** Antigravity as a model provider: one thing, made in Pi by the plugin's server. `agy` owns the sign-in. */
export const AntigravityProvider = antigravityPlugin.thing("provider", {
	implements: ModelProvider,
	version: 1,
	ticks: {},
	input: obj({}),
});
