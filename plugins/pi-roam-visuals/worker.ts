// The agents' tool. Its description is the whole rule of when to draw: it goes with every request, so every word of it
// is paid for each time.

import { arr, defineFacet, described, int, nul, num, obj, oneOf, opt, str, union } from "@earendil-works/pi-roam/v1";
import { defineExtension } from "@earendil-works/pi-roam/v1/worker";
import { defineTool, HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { SHOW_TOOL, visualsPlugin } from "./plugin.ts";
import { readVisual, wordsFor } from "./visual.ts";

const DESCRIPTION = `Draws a small visual in the chat, when seeing beats reading: 3+ numbers to compare (bars), a trend (line), steps that branch or loop (flow), 2-4 options on the same criteria (compare).
Not for one or two numbers, a plain list, a straight sequence or code. At most one per answer.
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
		title: text,
		kind: oneOf("bars", "line", "flow", "compare"),
		note: opt(described(text, "Source or caveat")),
		unit: opt(described(text, "bars, line: of all values")),
		labels: opt(described(arr(text), "bars, line: evenly spaced")),
		series: opt(described(arr(obj({ name: text, values: arr(union([num(), text, nul()])) })), "bars, line: up to 4")),
		steps: opt(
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
		),
		options: opt(arr(text)),
		rows: opt(
			described(
				arr(obj({ name: text, cells: arr(union([text, nul()])) })),
				'compare: a cell per option, "" for missing',
			),
		),
		pick: opt(described(int(), "Recommended option, from 1")),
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
