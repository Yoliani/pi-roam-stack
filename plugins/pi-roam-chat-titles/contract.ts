// What the plugin's hosts share: the settings of a place, the server object a session's worker renames through, and the
// worker object a person asks for a new title.

import {
	admin,
	arr,
	bool,
	editor,
	method,
	nul,
	obj,
	oneOf,
	Server,
	Session,
	SessionId,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { ModelId, ProviderId, ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { messages } from "./messages.ts";
import { titlesPlugin } from "./plugin.ts";

/** A model a person chose: its provider (the thing's id), its id there and how hard it thinks. */
export const Chosen = obj({ provider: ProviderId, model: ModelId, thinking: str({ max: 20 }) });
export type Chosen = Static<typeof Chosen>;

/** `model: null`: the default (`choose.ts`). */
export const TitleSettings = obj({ on: bool(), model: union([Chosen, nul()]) });
export type TitleSettings = Static<typeof TitleSettings>;

export const DEFAULTS: TitleSettings = { on: true, model: null };

/** What the settings show: the models a person can pick, and what the default would use (`null`: the chat's own). */
export const Models = obj({
	rows: arr(ProviderRows),
	preferred: union([obj({ provider: ProviderId, model: ModelId, name: str(), providerName: str() }), nul()]),
});
export type Models = Static<typeof Models>;

export const TitlesKind = titlesPlugin.thing("writer", {
	version: 1,
	// Which model reads a person's messages is their choice: a session's own agents can't change it.
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: { settings: TitleSettings },
	methods: {
		models: method(obj({}), Models),
		setOn: method(obj({ on: bool() }), TitleSettings),
		setModel: method(obj({ model: union([Chosen, nul()]) }), TitleSettings),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["settings", "models"], atLeast: viewer },
		use: { label: messages.message("tickUse"), for: "agents", gives: ["settings"], atLeast: viewer },
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "setOn", "setModel"],
			atLeast: { people: editor, agents: admin },
		},
	},
	input: TitleSettings,
	seed: { name: "Chat titles", input: DEFAULTS },
});

/** Session `session`'s names, for its own worker: both read the name as it is at that moment. */
export const TitleNames = titlesPlugin.remote("names", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		/** Whether the session is called `name`, waiting a little for Pi to have named it from its first message. */
		carries: method(obj({ name: str({ max: 200 }) }), bool()),
		/** Renames the session `to` only while it is still called `from`; whether it did. */
		rename: method(obj({ from: str({ max: 200 }), to: str({ min: 1, max: 200 }) }), bool()),
	},
});

/**
 * Why "Write a new title" gave none: no right to rename, switched off, no model to ask, nothing to name the chat from,
 * or the model gave nothing usable.
 */
export const NoTitle = oneOf("right", "off", "model", "failed", "empty");
export type NoTitle = Static<typeof NoTitle>;

export const Written = union([obj({ title: str({ max: 200 }) }), obj({ none: NoTitle })]);
export type Written = Static<typeof Written>;

/** Session `session`'s titles on its worker, for the server alone: it writes one and renames nothing. */
export const Titles = titlesPlugin.remote("session", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: { write: method(obj({}), Written) },
});

/** "Write a new title", for a person: refused without Rename at the session, before any model is asked. */
export const TitleDesk = titlesPlugin.remote("desk", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { write: method(obj({ session: SessionId }), Written) },
});
