// The plugin on the page: the tool's calls drawn in the transcript, the panel beside it, and the tool's switch in Settings.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CheckRow, ViewAgendaIcon } from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import {
	type CardCall,
	type Label,
	SessionParts,
	sidePart,
	type ToolCard,
	toolCard,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { COMPOSE_TOOL, GenuiToolsKind, TOOL_SWITCHES } from "./contract.ts";
import { ComposedCard, PanelView } from "./drawing.tsx";
import { messages } from "./messages.ts";
import { LIMITS, plain } from "./spec.ts";
import { PanelPane } from "./web-plugin.ts";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	toolCard(self, COMPOSE_TOOL, card);
	self.contribute(SessionParts, [
		sidePart({ token: PanelPane, title: messages.message("panel"), icon: ViewAgendaIcon, component: PanelView }),
	]);
	switchesPage(self, GenuiToolsKind, {
		title: messages.message("kind"),
		icon: ViewAgendaIcon,
		makeRow: CheckRow,
		note: messages.message("kindNote"),
		hiddenLine: messages.message("kindHidden"),
		switches: TOOL_SWITCHES,
		labels: { compose: { label: messages.message("composeLabel") } },
	});
});

export const card: ToolCard = {
	describe: (call) => label(call, "showed", "showedPlain"),
	// Also while its arguments stream in.
	running: (call) => label(call, "preparing", "preparingPlain"),
	summary: (count, place) => ({ message: messages.message("showedCount", count, place), count }),
	hasResult: (call) => call.status === "done" && call.args.kind === "object",
	result: ComposedCard,
};

function label({ args }: CardCall, titled: "showed" | "preparing", untitled: "showedPlain" | "preparingPlain"): Label {
	const title = args.kind === "object" ? plain(args.value.title, LIMITS.title) : "";
	return title === ""
		? { kind: "tool", verb: messages.message(untitled) }
		: { kind: "tool", verb: messages.message(titled, title), object: title };
}
