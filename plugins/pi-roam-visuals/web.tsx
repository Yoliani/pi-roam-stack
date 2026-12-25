// The plugin on the page: the tool's calls, drawn in the transcript.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { type CardCall, type Label, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";
import { SHOW_TOOL } from "./plugin.ts";
import { LIMITS, plain } from "./visual.ts";
import { VisualCard } from "./visual-card.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	toolCard(self, SHOW_TOOL, {
		describe,
		summary: (count, place) => ({ message: messages.message("drewCount", count, place), count }),
		hasResult: (call) => call.status === "done" && call.args.kind === "object",
		result: VisualCard,
	});
});

function describe({ args }: CardCall): Label {
	const title = args.kind === "object" ? plain(args.value.title, LIMITS.title) : "";
	return title === ""
		? { kind: "tool", verb: messages.message("drewPlain") }
		: { kind: "tool", verb: messages.message("drew", title), object: title };
}
