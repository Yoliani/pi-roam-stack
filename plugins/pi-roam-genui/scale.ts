// The arithmetic of the charts: round ticks over the values, and lines that break where a value is missing.

export type Scale = {
	readonly from: number;
	readonly to: number;
	readonly ticks: readonly number[];
	readonly step: number;
};

/** Round ticks around `low` to `high`; from zero where `zero` asks, or where zero is near. */
export function scaleOf(low: number, high: number, zero: boolean): Scale {
	const near = zero || (low >= 0 && low <= (high - low) * 0.5) || (high <= 0 && -high <= (high - low) * 0.5);
	let [from, to] = near ? [Math.min(0, low), Math.max(0, high)] : [low, high];
	if (from === to) [from, to] = from === 0 ? [0, 1] : [Math.min(from, from * 2), Math.max(from, from * 2)];
	const rough = (to - from) / 4;
	const size = 10 ** Math.floor(Math.log10(rough));
	const step = size * ([1, 2, 5, 10].find((each) => each * size >= rough * 0.999) ?? 10);
	const first = Math.floor(from / step + 1e-9);
	const last = Math.ceil(to / step - 1e-9);
	const ticks = Array.from({ length: last - first + 1 }, (_, index) =>
		Number(((first + index) * step).toPrecision(12)),
	);
	return { from: ticks[0]!, to: ticks.at(-1)!, ticks, step };
}

/** Where `value` stands on `scale`, from 0 to 100. */
export const share = ({ from, to }: Scale, value: number) => ((value - from) / (to - from)) * 100;

/** An SVG path through `values`, broken at each missing one. */
export function pathOf(
	values: readonly (number | null)[],
	x: (at: number) => number,
	y: (value: number) => number,
): string {
	let open = false;
	return values
		.map((value, at) => {
			if (value === null) {
				open = false;
				return "";
			}
			const point = `${open ? "L" : "M"}${x(at).toFixed(3)} ${y(value).toFixed(3)}`;
			open = true;
			return point;
		})
		.join("");
}

/** The labels that fit under a line: the first, the last and as many between as `most` allows. */
export function shownLabels(count: number, most: number): readonly number[] {
	if (count <= most) return Array.from({ length: count }, (_, at) => at);
	const every = (count - 1) / (most - 1);
	return Array.from({ length: most }, (_, at) => Math.round(at * every));
}
