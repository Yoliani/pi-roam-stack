// The plugin on the page: the tool's calls, drawn in the transcript.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { type CardCall, type Label, type ToolCard, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";
import { SHOW_TOOL } from "./plugin.ts";
import { LIMITS, plain } from "./visual.ts";
import { VisualCard } from "./visual-card.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	toolCard(self, SHOW_TOOL, card);
});

export const card: ToolCard = {
	describe: (call) => label(call, "drew", "drewPlain"),
	// Also while its arguments stream in.
	running: (call) => label(call, "drawing", "drawingPlain"),
	summary: (count, place) => ({ message: messages.message("drewCount", count, place), count }),
	hasResult: (call) => call.status === "done" && call.args.kind === "object",
	result: VisualCard,
};

function label({ args }: CardCall, titled: "drew" | "drawing", untitled: "drewPlain" | "drawingPlain"): Label {
	const title = args.kind === "object" ? plain(args.value.title, LIMITS.title) : "";
	return title === ""
		? { kind: "tool", verb: messages.message(untitled) }
		: { kind: "tool", verb: messages.message(titled, title), object: title };
}
