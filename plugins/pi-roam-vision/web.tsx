// The plugin on the page: its settings, and the tool's calls in the transcript.

import { defineFacet, lastName, Translations } from "@earendil-works/pi-roam/v1";
import { thingPage, VisibilityIcon } from "@earendil-works/pi-roam/v1/web";
import { type CardCall, type Label, type ToolCard, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { VisionKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { LOOK_TOOL } from "./plugin.ts";
import { READ, VisionMake, VisionSettingsPart } from "./settings.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, VisionKind, {
		title: messages.message("title"),
		icon: VisibilityIcon,
		views: [],
		configuration: true,
		make: { component: VisionMake },
		settings: { component: VisionSettingsPart, read: READ },
		hiddenLine: messages.message("hiddenLine"),
	});
	toolCard(self, LOOK_TOOL, card);
});

export const card: ToolCard = {
	describe: (call) => label(call, "cardLooked"),
	running: (call) => label(call, "cardLooking"),
	summary: (count, place) => ({ message: messages.message("cardCount", count, place), count }),
	description: ({ details, status }) => {
		if (status !== "done" || typeof details !== "object" || details === null || Array.isArray(details))
			return undefined;
		const { model, provider, cost } = details;
		if (typeof model !== "string" || typeof provider !== "string") return undefined;
		return messages.message("by", model, provider, typeof cost === "number" ? cost : null);
	},
	file: (call) => pathsOf(call)[0],
	input: ({ args }) =>
		args.kind === "object" && typeof args.value.question === "string" ? { code: args.value.question } : null,
};

/** The model's arguments, unchecked: also half written, while they stream in. */
function pathsOf({ args }: CardCall): readonly string[] {
	const paths = args.kind === "object" ? args.value.paths : undefined;
	return Array.isArray(paths) ? paths.filter((path): path is string => typeof path === "string" && path !== "") : [];
}

type Words = "cardLooked" | "cardLooking";

function label(call: CardCall, words: Words): Label {
	const paths = pathsOf(call);
	const [first] = paths;
	if (first === undefined) return { kind: "read", verb: messages.message(`${words}Plain`) };
	if (paths.length > 1) return { kind: "read", verb: messages.message(`${words}Many`, paths.length) };
	const object = lastName(first);
	return { kind: "read", verb: messages.message(words, object), object };
}
