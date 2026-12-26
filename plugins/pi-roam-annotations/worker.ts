// The session's side: writes a message's comments out for the agent. They are in the message itself, so there is
// nothing to look up and nothing the agent may not read.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { mentionExpander } from "@earendil-works/pi-roam/v1/worker/mentions";
import { fitted } from "./agent-text.ts";
import { CommentsMention } from "./contract.ts";

export default defineFacet((_host, self) => {
	mentionExpander(self, CommentsMention, {
		ids: () => [],
		available: () => ({ kind: "readable" }),
		expand: async ({ comments }, _at, budget) => {
			const { text, left } = fitted(comments, budget.bytes);
			return {
				kind: "expanded",
				attributes: [],
				content: text === "" ? [] : [{ type: "text", text }],
				...(left === 0
					? {}
					: { cut: `${left} of the ${comments.length} comments did not fit: ask the sender for them` }),
			};
		},
	});
});
