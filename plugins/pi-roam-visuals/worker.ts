// The agents' tool. Its description is the whole rule of when to draw: it goes with every request, so every word of it
// is paid for each time.

import { arr, defineFacet, described, int, nul, num, obj, oneOf, opt, str, union } from "@earendil-works/pi-roam/v1";
import { defineExtension } from "@earendil-works/pi-roam/v1/worker";
import { defineTool, HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { SHOW_TOOL, visualsPlugin } from "./plugin.ts";
import { readVisual, wordsFor } from "./visual.ts";

const DESCRIPTION = `Draws a small visual in the chat, when seeing beats reading: 3+ numbers to compare (bars), a trend (line), steps that branch or loop (flow), 2-4 options on the same criteria (compare).
Not for one or two numbers, a plain list, a straight sequence or code. At most one per answer. Only if the result says you may correct it: one more call with that fault fixed, never a third.
Never invent data: null is missing, 0 is zero.
Don't retell the drawing: after it, at most three short sentences with the conclusion, the risk or what to decide, clear without it.`;

const text = str();

const show = defineTool({
	name: SHOW_TOOL,
	// The model's alone: a script's calls are kept cut, and a cut one can't be drawn.
	direct: true,
	callers: ["model"],
	// A subagent reports in text.
	scope: "main",
	description: DESCRIPTION,
	// Loose on purpose: what doesn't fit is shown as a table (`readVisual`), not refused.
	parameters: obj({
		// First: with the plugin off, Pi names the call by its first text.
		title: described(text, "The conclusion, not the topic"),
		kind: oneOf("bars", "line", "flow", "compare"),
		note: opt(described(text, "Source or caveat")),
		unit: opt(described(text, "bars, line: of all values")),
		labels: opt(described(arr(text), "bars, line: evenly spaced; at most 40 bars in all, 120 points")),
		series: opt(
			described(
				arr(obj({ name: text, values: arr(union([num(), text, nul()])) })),
				"bars, line: up to 4, each a value per label",
			),
		),
		steps: opt(
			described(
				arr(
					obj({
						text,
						note: opt(text),
						next: opt(
							described(
								arr(obj({ to: int(), label: opt(text) })),
								"Step numbers from 1; left out: the following; []: ends",
							),
						),
					}),
				),
				"flow: up to 12",
			),
		),
		options: opt(described(arr(text), "compare: 2-4 names")),
		rows: opt(
			described(
				arr(obj({ name: text, cells: arr(union([text, nul()])) })),
				'compare: up to 12, a cell per option, "" for missing',
			),
		),
		pick: opt(described(int(), "compare: recommended option, from 1")),
	}),
	replay: "safe",
	execute: async (args) => ({
		output: [{ type: "text", text: wordsFor(readVisual(args)) }],
		// When it was drawn (`arrival.ts`).
		details: { at: Date.now() },
	}),
});

export default defineFacet((_host, self) => {
	self.contribute(HarnessPlugins, [defineExtension({ name: visualsPlugin.id("agent"), tools: [show] })]);
});
