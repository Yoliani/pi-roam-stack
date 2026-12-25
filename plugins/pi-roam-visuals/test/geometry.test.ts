// Where a drawing's parts go.
import assert from "node:assert/strict";
import { it } from "node:test";
import { barScale, jumpsOf, lineScale, namedLabels, pathOf, spread } from "../geometry.ts";
import { type Chart, type Flow, readVisual } from "../visual.ts";
import { FLOW, TANGLE } from "./samples.ts";

const chart = (values: (number | null)[]) =>
	readVisual({ kind: "line", title: "x", labels: values.map(String), series: [{ name: "", values }] }) as Chart;

it("bars start at zero", () => {
	assert.deepEqual(barScale(chart([980, 990, 1000])), { from: 0, to: 1000 });
	assert.deepEqual(barScale(chart([-5, 10])), { from: -5, to: 10 });
	assert.deepEqual(barScale(chart([-3, -8])), { from: -8, to: 0 });
	assert.deepEqual(barScale(chart([0, 0])), { from: 0, to: 1 });
});

it("a line's scale holds every value between round, different ticks", () => {
	for (const values of [
		[980, 990, 1000],
		[7, 7],
		[-7, -7],
		[0, 0],
		[-3, 12],
		[0.9975, 1.0025],
		[1e15, 1e15 - 1],
		[1e-12, 3e-12],
		[-1e15, 1e15],
	]) {
		const { from, to, ticks } = lineScale(chart(values));
		assert.ok(from <= Math.min(...values) && to >= Math.max(...values), `${values}: ${ticks}`);
		assert.ok(ticks.length >= 2 && ticks.length <= 7 && new Set(ticks).size === ticks.length, `${values}: ${ticks}`);
	}
	assert.deepEqual(lineScale(chart([505, 1320])).ticks, [500, 750, 1000, 1250, 1500]);
});

it("a line breaks where a value is missing", () => {
	assert.equal(
		pathOf(
			[1, 2, null, 4],
			(at) => at,
			(value) => value,
		),
		"M0.00 1.00L1.00 2.00M3.00 4.00",
	);
});

it("labels at the lines' ends keep their order and stand clear", () => {
	assert.deepEqual(spread([50, 100], 20, 200), [50, 100]);
	assert.deepEqual(spread([198, 199, 197, 0], 20, 200), [170, 190, 150, 10]);
});

it("the labels under a line hold its ends, fewer where they are long", () => {
	assert.deepEqual(namedLabels(Array(8).fill("1 Dec")), [0, 2, 4, 7]);
	assert.deepEqual(namedLabels(Array(8).fill("a long name for a month")), [0, 7]);
	assert.deepEqual(namedLabels(["a", "b"]), [0, 1]);
});

it("arrows past other steps get lanes: those to one step share it, others only where they don't meet", () => {
	const jumps = (sample: object) => jumpsOf((readVisual(sample) as Flow).steps);
	assert.deepEqual(jumps(FLOW), [
		{ from: 1, to: 3, lane: 0 },
		{ from: 4, to: 6, lane: 0 },
		{ from: 6, to: 3, lane: 0 },
	]);
	assert.deepEqual(jumps(TANGLE), [
		{ from: 3, to: 5, lane: 0 },
		{ from: 0, to: 4, lane: 1 },
		{ from: 2, to: 1, lane: 0 },
		{ from: 2, to: 0, lane: 1 },
		{ from: 3, to: 0, lane: 1 },
	]);
	const all = Array.from({ length: 12 }, (_, at) => ({ to: at + 1 }));
	const dense = jumps({ kind: "flow", title: "x", steps: all.map(() => ({ text: "a", next: all })) });
	assert.ok(dense.every(({ lane }) => lane < 4));
});

it("draws one arrow for two exits of a step to the same one", () => {
	const exits = [
		{ to: 2, label: "yes" },
		{ to: 2, label: "maybe" },
	];
	const steps = [exits, [{ to: 2, label: "" }], []].map((each) => ({ text: "a", note: "", exits: each }));
	assert.deepEqual(jumpsOf(steps), [{ from: 0, to: 2, lane: 0 }]);
});
