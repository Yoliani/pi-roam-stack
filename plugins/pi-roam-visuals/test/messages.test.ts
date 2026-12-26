// Numbers as people read them.
import assert from "node:assert/strict";
import { it } from "node:test";
import { barScale, finest, lineScale } from "../geometry.ts";
import { amount, tick } from "../messages.ts";
import { type Chart, readVisual } from "../visual.ts";

/** The values as their chart writes them. */
function written(kind: "bars" | "line", values: number[], unit = "") {
	const labels = values.map((_, at) => `L${at}`);
	const chart = readVisual({ kind, title: "x", unit, labels, series: [{ name: "", values }] }) as Chart;
	const step = finest(chart, kind === "bars" ? barScale(chart) : lineScale(chart));
	return values.map((value) => amount(value, unit, step));
}

it("a value has its unit, and as many decimals as its chart needs", () => {
	assert.equal(amount(1240, "ms", 1), "1,240 ms");
	assert.equal(amount(12.4, "%", 0.03), "12.4%");
	assert.equal(amount(48.33333, "", 0.38), "48.33");
	assert.equal(amount(1.0025, "", 0.00001), "1.0025", "close values stay apart");
	assert.equal(amount(0.00031, "s", 0.5), "0.00031 s", "small is not zero");
	assert.equal(amount(0, "s", 0.5), "0 s");
});

it("different values never read the same, whatever the scale", () => {
	assert.deepEqual(written("bars", [99.995, 99.999], "%"), ["99.995%", "99.999%"]);
	assert.deepEqual(written("bars", [1.0025, 1.0026], "s"), ["1.0025 s", "1.0026 s"]);
	assert.deepEqual(written("line", [99.999, 99.996, 60], "%"), ["99.999%", "99.996%", "60%"]);
	assert.deepEqual(written("bars", [1e-12, 2e-12, 1]), ["0.000000000001", "0.000000000002", "1"]);
	assert.deepEqual(
		written("bars", [0.1 + 0.2, 0.3, 5]),
		["0.3", "0.3", "5"],
		"a computer's rounding is no difference",
	);
	assert.deepEqual(written("bars", [48.33333, 110, 380]), ["48.33", "110", "380"], "no more decimals than needed");
});

it("a currency's sign stands before its number", () => {
	assert.equal(amount(1200, "$", 1), "$1,200");
	assert.equal(amount(-12.5, "€", 0.01), "-€12.5");
	assert.equal(amount(9, "£ a month", 0.01), "£9 a month");
	assert.equal(amount(0.00031, "$", 0.5), "$0.00031");
	assert.equal(amount(5, "kr", 0.01), "5 kr");
});

it("an axis writes large values short, unless that would make two the same", () => {
	assert.equal(tick(2_500_000, 500_000, 3_000_000), "2.5M");
	assert.equal(tick(1500, 250, 1500), "1,500");
	assert.equal(tick(1_000_200, 100, 1_000_400), "1,000,200");
	assert.equal(tick(0.9975, 0.0025, 1.0025), "0.9975");
	assert.equal(tick(2.5, 2.5, 10), "2.5");
});
