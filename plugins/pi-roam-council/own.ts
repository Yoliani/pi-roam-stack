// What only the plugin's own facets share: a discussion's calls on a session's worker. Data only.

import { bool, int, method, num, obj, oneOf, Session, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { councilPlugin } from "./plugin.ts";

export const Call = obj({ model: ModelChoice, system: str(), prompt: str(), maxTokens: int({ min: 1 }) });
export type Call = Static<typeof Call>;

/** What became of a call: `cost` in dollars, 0 where there is none or it isn't known. */
export const Reply = obj({
	kind: oneOf("answered", "failed"),
	/** What it said, or why it failed. */
	text: str(),
	cut: bool(),
	cost: num(),
});
export type Reply = Static<typeof Reply>;

/** The calls of session `session`, on its worker, for the server alone. */
export const Room = councilPlugin.remote("room", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		/** Answers once the session has this model ready, or that it hasn't. */
		has: method(ModelChoice, Reply),
		ask: method(Call, Reply),
	},
});
