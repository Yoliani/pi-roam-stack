// Where a drawing's parts go, as shares of its size: pure, so it is tested without a page.

import type { Chart, Series, Step } from "./visual.ts";

export type Scale = { readonly from: number; readonly to: number };

/** Values closer than this, as a share of them, are one value: no chart shows the difference. */
const SAME = 1e-9;

const valuesOf = (chart: Chart) =>
	chart.series.flatMap(({ values }) => values).filter((value): value is number => value !== null);

/** Where `value` is between a scale's ends, from 0 to 100. */
export const share = ({ from, to }: Scale, value: number) => ((value - from) / (to - from)) * 100;

/** Bars start at zero, whatever their values: a bar's length is its value. */
export function barScale(chart: Chart): Scale {
	const values = valuesOf(chart);
	const from = Math.min(0, ...values);
	const to = Math.max(0, ...values);
	return from === to ? { from: 0, to: 1 } : { from, to };
}

/** A line's scale may start elsewhere, on round values: `ticks` are those from its start to its end, `step` apart. */
export function lineScale(chart: Chart): Scale & { readonly ticks: readonly number[]; readonly step: number } {
	const values = valuesOf(chart);
	let low = Math.min(...values);
	let high = Math.max(...values);
	// A flat line, or one as good as flat: its height above zero is what there is to see.
	if (high - low <= Math.max(Math.abs(high), Math.abs(low)) * SAME) {
		low = Math.min(0, low);
		high = Math.max(0, high);
	}
	const rough = (high - low || 1) / 4;
	const power = 10 ** Math.floor(Math.log10(rough));
	const step = power * ([1, 2, 2.5, 5].find((each) => each * power >= rough * 0.999) ?? 10);
	const first = Math.floor(low / step + 1e-6);
	const last = Math.max(Math.ceil(high / step - 1e-6), first + 1);
	const ticks = Array.from({ length: last - first + 1 }, (_, at) => Number(((first + at) * step).toPrecision(12)));
	return { from: ticks[0]!, to: ticks.at(-1)!, ticks, step };
}

/**
 * The step a chart's numbers are written in: a thousandth of its scale, or less where two values are closer, so that no
 * two of them read the same.
 */
export function finest(chart: Chart, { from, to }: Scale): number {
	const values = valuesOf(chart).sort((a, b) => a - b);
	const gaps = values.slice(1).flatMap((value, at) => {
		const gap = value - values[at]!;
		return gap > Math.max(Math.abs(value), Math.abs(values[at]!)) * SAME ? [gap / 10] : [];
	});
	return Math.min((to - from) / 1000, ...gaps);
}

/** A line's path, broken where a value is missing. */
export function pathOf(values: Series["values"], x: (at: number) => number, y: (value: number) => number): string {
	return values
		.map((value, at) =>
			value === null
				? ""
				: `${(values[at - 1] ?? null) === null ? "M" : "L"}${x(at).toFixed(2)} ${y(value).toFixed(2)}`,
		)
		.join("");
}

/** Whether the value at `at` has no neighbour to be joined to: only its mark can show it. */
export const alone = (values: Series["values"], at: number) =>
	(values[at - 1] ?? null) === null && (values[at + 1] ?? null) === null;

/** `wanted` places moved apart until each is `gap` from the next, all between 0 and `size`, in the same order. */
export function spread(wanted: readonly number[], gap: number, size: number): readonly number[] {
	const order = wanted.map((_, at) => at).sort((a, b) => wanted[a]! - wanted[b]!);
	const placed = [...wanted];
	let least = gap / 2;
	for (const at of order) {
		placed[at] = Math.max(placed[at]!, least);
		least = placed[at]! + gap;
	}
	let most = size - gap / 2;
	for (const at of order.toReversed()) {
		placed[at] = Math.min(placed[at]!, most);
		most = placed[at]! - gap;
	}
	return placed;
}

/** The labels that fit under a line, always its ends: about 36 characters in a phone's plot. */
export function namedLabels(labels: readonly string[]): readonly number[] {
	const longest = Math.max(...labels.map((label) => label.length));
	const fit = Math.min(5, Math.max(2, Math.floor(36 / (longest + 2))));
	const last = labels.length - 1;
	const every = Math.ceil(last / (fit - 1));
	return [...labels.keys()].filter((at) => at === last || (at % every === 0 && last - at >= every));
}

/** An arrow past other steps, in a lane beside them: 0 is nearest. Those leading down run on one side, up on the other. */
export type Jump = { readonly from: number; readonly to: number; readonly lane: number };

const LANES = 4;

/**
 * The arrows between steps that aren't neighbours, or lead back. Arrows to one step share a lane, for they join; others
 * share it only where they don't meet. Two exits of a step to the same one are one arrow. Past `LANES` an exit is left
 * to its words.
 */
export function jumpsOf(steps: readonly Step[]): readonly Jump[] {
	const edges = steps.flatMap(({ exits }, from) => exits.map(({ to }) => ({ from, to })));
	const jumps: Jump[] = [];
	for (const down of [true, false]) {
		const reaches = steps
			.map((_, to) => ({ to, froms: [...new Set(edges.filter((each) => each.to === to).map(({ from }) => from))] }))
			.map(({ to, froms }) => ({ to, froms: froms.filter((from) => (down ? from < to - 1 : from > to)) }))
			.filter(({ froms }) => froms.length > 0)
			.map(({ to, froms }) => ({ to, froms, top: Math.min(to, ...froms), bottom: Math.max(to, ...froms) }))
			// The shortest nearest the steps, so fewer lines cross.
			.sort((a, b) => a.bottom - a.top - (b.bottom - b.top));
		const lanes: (typeof reaches)[] = [];
		for (const reach of reaches) {
			let lane = lanes.findIndex((held) => held.every((each) => each.bottom < reach.top || each.top > reach.bottom));
			if (lane < 0) lane = lanes.push([]) - 1;
			lanes[lane]!.push(reach);
			if (lane < LANES) jumps.push(...reach.froms.map((from) => ({ from, to: reach.to, lane })));
		}
	}
	return jumps;
}
