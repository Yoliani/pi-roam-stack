// The Vision settings of a place: whether agents get the tool, and which model looks at the pictures. Pi has one, and a
// place overrides it, as with the other agent tools. The nearest one applies.

import {
	admin,
	arr,
	bool,
	editor,
	type IdOf,
	method,
	nul,
	num,
	obj,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { AgentTools } from "@earendil-works/pi-roam/v1/harness";
import { ModelId, ProviderId, ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { messages } from "./messages.ts";
import { visionPlugin } from "./plugin.ts";

/** A model by its model provider (the thing's id) and its id there. */
export const ModelRef = obj({ provider: ProviderId, model: ModelId });
export type ModelRef = Static<typeof ModelRef>;

/** `model`: the one a person chose; `null`: chosen automatically (`choose.ts`). */
export const VisionSettings = obj({ on: bool(), model: union([ModelRef, nul()]) });
export type VisionSettings = Static<typeof VisionSettings>;

export const DEFAULTS: VisionSettings = { on: true, model: null };

/** The model that looks, with who gets the pictures and about what one costs in dollars (`null`: price unknown). */
export const Looker = obj({
	provider: ProviderId,
	providerName: str(),
	model: ModelId,
	name: str(),
	perPicture: union([num(), nul()]),
});
export type Looker = Static<typeof Looker>;

/** The model that looks here now; `null`: none does (none can see, or the chosen one isn't offered here). */
export const LookerOrNull = union([Looker, nul()]);

/** What the settings show: the models that can see, and the one that looks. */
export const Models = obj({ rows: arr(ProviderRows), looker: LookerOrNull });
export type Models = Static<typeof Models>;

export const VisionKind = visionPlugin.thing("tools", {
	implements: AgentTools,
	version: 1,
	// What agents may do and where pictures go is a person's choice: a session's own agents can't change it.
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	state: { settings: VisionSettings },
	methods: {
		models: method(obj({}), Models),
		looker: method(obj({}), LookerOrNull),
		setOn: method(obj({ on: bool() }), VisionSettings),
		setModel: method(obj({ model: union([ModelRef, nul()]) }), VisionSettings),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["settings", "models", "looker"], atLeast: viewer },
		use: { label: messages.message("tickUse"), for: "agents", gives: ["read"], atLeast: viewer },
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "setOn", "setModel"],
			atLeast: { people: editor, agents: admin },
		},
	},
	input: VisionSettings,
	seed: { name: "Vision", input: DEFAULTS },
});

export type VisionId = IdOf<typeof VisionKind>;
