// The agents' tool, and the panel it fills. The tool's description is the agents' whole guide: it goes with every
// request, so every word of it is paid for each time.

import {
	arr,
	bool,
	defineFacet,
	described,
	type JsonValue,
	map,
	obj,
	opt,
	str,
	unknown,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	againWhen,
	defineTool,
	managedPart,
	Shows,
	switchesTools,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { COMPOSE_TOOL, GenuiToolsKind, TOOL_SWITCHES } from "./contract.ts";
import { PanelDoc, servePanel } from "./panel-doc.ts";
import { PANEL_PART } from "./plugin.ts";
import { type Composed, readComposed } from "./spec.ts";

export const DESCRIPTION = `Puts parts the person can use into the chat: to sort, fill in, press or come back to, or several that belong together. Else answer in Markdown: it draws tables, code and mermaid. One chart, flow or comparison alone: your visuals tool, if you have one. A question you can't go on without: your asking tool. Code of your own or state people share: a widget.
panel: true keeps it beside the chat, in place of what was there: for what you update as you work. No items empties it.
Items, top to bottom, each {type, ...} (? optional; tone: good|warn|bad|info):
text {text: Markdown}
stats {stats: [{label, value, note?, tone?}]}
table {columns: [name], rows: [[cell]], bars?: [column], send?} cell: text, number, null or {text, tone}; send: button for the rows they tick
chart {kind: bars|stacked|line, labels, series: [{name, values}], unit?}
progress {bars: [{label, value, of?, note?, tone?}]} of: 100
steps {steps: [{text, note?, state?: done|now|next|failed}]}
notice {title, text?, tone?}
diagram {code: mermaid}
columns {columns: [[item]]}
tabs {tabs: [{name, items}]}
fold {title, items}
choices {question, options: [{name, note?, pick?}], many?, send?} pick: you recommend it
form {fields: [{id?, label, kind: text|long|number|slider|date|one|many|yes, value?, options?, min?, max?, step?, unit?, hint?, required?}], results?: [{label, formula, unit?}], send?} results follow the fields by id, "price * months"; without send it only calculates
actions {buttons: [label]}
quiz {questions: [{question, options: [text], answer: from 1, why?}]}
send is a button's words. A press comes back as the person's message with those words and what they filled in, and allows no more than typing it would. After asking, end your turn with one short line.
Write in the person's language. Never ask for passwords, keys or codes. Never invent data: null is missing. Don't repeat the parts in text.`;

const compose = defineTool({
	name: COMPOSE_TOOL,
	// The model's alone: a script's calls are kept cut, and a cut one can't be drawn.
	direct: true,
	callers: ["model"],
	// A subagent reports in text.
	scope: "main",
	description: DESCRIPTION,
	// Loose on purpose: what doesn't fit shows as plain lines (`readComposed`), not refused.
	parameters: obj({
		// First: with the plugin off, Pi names the call by its first text.
		title: opt(str()),
		panel: opt(bool()),
		items: described(arr(map(unknown())), "Parts as described above"),
	}),
	replay: "safe",
	execute: async (args, api, context) => {
		const composed = readComposed(args);
		if (composed.items.length === 0 && !composed.panel)
			return { output: [{ type: "text", text: `Nothing to show. ${faultsOf(composed)}`.trim() }], isError: true };
		if (composed.panel) {
			const shown =
				composed.items.length === 0 ? null : { call: api.callId, at: api.now(), args: args as JsonValue };
			const before = await api.commit(async (tx) => {
				const kept = await tx.doc(PanelDoc);
				const title = kept.shown === null ? undefined : readComposed(kept.shown.args).title;
				kept.shown = shown;
				return { title };
			}, context);
			// Opened once for what is new in it: a person who closed it isn't interrupted by each update.
			if (shown !== null && before.title !== composed.title)
				await chord(
					async (ctx) => (await ctx.get(Shows, {})).showPart({ part: PANEL_PART, value: "" }, ctx),
					context,
				);
		}
		return { output: [{ type: "text", text: wordsFor(composed) }] };
	},
});

/** What the agent is told: how the person sees it. It has the content already, in its own call. */
export function wordsFor(composed: Composed): string {
	const where = !composed.panel ? "Shown." : composed.items.length === 0 ? "Panel emptied." : "Shown in the panel.";
	const next = composed.asks && !composed.panel ? "It waits for the person: end your turn now." : "";
	return [where, faultsOf(composed), next].filter((each) => each !== "").join(" ");
}

function faultsOf({ faults }: Composed): string {
	if (faults.length === 0) return "";
	const more = faults.length > 6 ? `; ${faults.length - 6} more` : "";
	return `Not as asked: ${faults.slice(0, 6).join("; ")}${more}. Show it again only if the person can't do without.`;
}

export default defineFacet((host, self) => {
	servePanel(host);
	// The nearest place's switch decides. Pi's own helper for this is for tools of scripts, not for the model's.
	thingHarness(self, GenuiToolsKind, (things) => {
		const nearest = things.at(-1);
		const use = nearest && withTicks(nearest.ref, "use");
		if (use === undefined) return {};
		const off = use.disabled.value;
		return {
			tools: off.includes("compose") ? [] : [compose],
			...managedPart(off),
			again: againWhen([use.disabled], (now) => now.join()),
		};
	});
	switchesTools(self, GenuiToolsKind, {
		description: "Whether agents may put forms, choices, tables and charts into the chat and its panel.",
		names: TOOL_SWITCHES,
		seed: "Generative UI",
		scope: "main",
	});
});
