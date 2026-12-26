// The plugin's texts people read.

import { formatNumber } from "@earendil-works/pi-roam/v1";
import { visualsPlugin } from "./plugin.ts";

/** Units written before their number: a currency's sign, maybe with more after it ("$ a month"). */
const CURRENCY = /^([$€£¥])(.*)$/;

/** A value with its unit. `finest` is the step its chart's numbers are written in: a small one is never rounded to zero. */
export function amount(value: number, unit: string, finest: number): string {
	const decimals = Math.max(2, Math.ceil(-Math.log10(finest) - 1e-9));
	const tiny = value !== 0 && Math.abs(value) < 10 ** -decimals;
	const write = (each: number) =>
		formatNumber(each, tiny ? { maximumSignificantDigits: 2 } : { maximumFractionDigits: decimals });
	const [, sign, rest] = CURRENCY.exec(unit) ?? [];
	if (sign !== undefined) return `${value < 0 ? "-" : ""}${sign}${write(Math.abs(value))}${rest}`;
	const number = write(value);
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
		drawing: (title: string) => `Drawing ${title}`,
		drawingPlain: "Drawing a visual",
		drew: (title: string) => `Drew ${title}`,
		drewPlain: "Drew a visual",
		drewCount: (count: number, place: "first" | "later") =>
			`${place === "first" ? "Drew" : "drew"} ${count === 1 ? "a visual" : `${count} visuals`}`,
		missing: "no data",
		startsAt: (value: string) => `The axis starts at ${value}, not at zero.`,
		allValues: "All values",
		range: (kind: "bars" | "line", low: string, high: string) =>
			`${kind === "bars" ? "Bar chart" : "Line chart"}. Lowest: ${low}. Highest: ${high}.`,
		gaps: (count: number) => (count === 1 ? "1 value is missing." : `${count} values are missing.`),
		flowOf: (count: number) => (count === 1 ? "Flow of 1 step." : `Flow of ${count} steps.`),
		leadsTo: (label: string, step: string) => `${label === "" ? "Goes" : `${label}: goes`} to ${step}`,
		backTo: (label: string, step: string) => `${label === "" ? "Goes" : `${label}: goes`} back to ${step}`,
		ends: "Ends here",
		copy: "Copy data",
		copied: "Data copied",
		copyFailed: "The data couldn't be copied",
		recommended: "Recommended",
		step: "Step",
		stepText: "What happens",
		stepNote: "Note",
		stepLeadsTo: "Leads to",
		moreRows: (count: number) => (count === 1 ? "1 more row not shown." : `${count} more rows not shown.`),
		moreColumns: (count: number) => (count === 1 ? "1 more column not shown." : `${count} more columns not shown.`),
		mismatch: "Shown as a table: the rows and columns don't match in number.",
		notNumbers: "Shown as a table: some values can't be drawn as numbers.",
		tooMany: "Shown as a table: too much to read in a drawing.",
		badSteps: "Shown as a table: a step is empty or leads to no step.",
		nothing: "It came without data to draw.",
	},
});
