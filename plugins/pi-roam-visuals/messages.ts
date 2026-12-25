// The plugin's texts people read.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import { visualsPlugin } from "./plugin.ts";

/**
 * A value with its unit. `span` is how far its chart's scale reaches: values close together keep the decimals that tell
 * them apart, and a small one is never rounded to zero.
 */
export function amount(value: number, unit: string, span: number): string {
	const decimals = Math.max(2, 3 - Math.floor(Math.log10(span)));
	const tiny = value !== 0 && Math.abs(value) < 10 ** -decimals;
	const number = formatNumber(value, tiny ? { maximumSignificantDigits: 2 } : { maximumFractionDigits: decimals });
	return unit === "" ? number : unit === "%" ? `${number}%` : `${number} ${unit}`;
}

/** A round value on an axis whose others are `step` away, in short where that still tells them apart ("2.5M"). */
export function tick(value: number, step: number, largest: number): string {
	return largest >= 10_000 && step >= largest / 100
		? formatNumber(value, { notation: "compact", maximumSignificantDigits: 4 })
		: formatNumber(value, { maximumFractionDigits: Math.max(0, 1 - Math.floor(Math.log10(step))) });
}

export const messages = visualsPlugin.messages({
	en: {
		amount,
		tick,
		drew: (title: string) => `Drew ${title}`,
		drewPlain: "Drew a visual",
		drewCount: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Drew" : "drew"} ${count === 1 ? "a visual" : `${count} visuals`}`,
		missing: "no data",
		startsAt: (value: string) => `The axis starts at ${value}, not at zero.`,
		range: (kind: "bars" | "line", low: string, high: string) =>
			`${kind === "bars" ? "Bar chart" : "Line chart"}. Lowest: ${low}. Highest: ${high}.`,
		gaps: (count: number) => (count === 1 ? "1 value is missing." : `${count} values are missing.`),
		flowOf: (count: number) => (count === 1 ? "Flow of 1 step." : `Flow of ${count} steps.`),
		leadsTo: (label: string, step: string) => `${label === "" ? "Goes" : `${label}: goes`} to ${step}`,
		backTo: (label: string, step: string) => `${label === "" ? "Goes" : `${label}: goes`} back to ${step}`,
		ends: "Ends here",
		recommended: "Recommended",
		moreRows: (count: number) => (count === 1 ? "1 more row not shown." : `${count} more rows not shown.`),
		moreColumns: (count: number) => (count === 1 ? "1 more column not shown." : `${count} more columns not shown.`),
		mismatch: "Shown as a table: the rows and columns don't match in number.",
		notNumbers: "Shown as a table: some values can't be drawn as numbers.",
		tooMany: "Shown as a table: too much to read in a drawing.",
		badSteps: "Shown as a table: a step is empty or leads to no step.",
		nothing: "It came without data to draw.",
	},
});
