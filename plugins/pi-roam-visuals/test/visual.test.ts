// What an agent's data becomes: the limits, the reasons it isn't drawn, and what the agent is told.
import assert from "node:assert/strict";
import { it } from "node:test";
import { rowsOf, tabbed } from "../copy.ts";
import { type Chart, type Compare, type Flow, LIMITS, plain, readVisual, type Table, wordsFor } from "../visual.ts";
import * as samples from "./samples.ts";

const bars = (values: unknown[], more: object = {}) => ({
	kind: "bars",
	title: "Build",
	labels: values.map((_, at) => `L${at + 1}`),
	series: [{ name: "Time", values }],
	...more,
});

it("draws what it is asked", () => {
	for (const [name, sample] of Object.entries(samples)) {
		if (sample === samples.UNUSABLE || sample === samples.LOST_STEP) continue;
		assert.equal(readVisual(sample).kind, sample.kind, name);
		assert.match(wordsFor(readVisual(sample)), sample === samples.HOSTILE ? /^Drawn\. 1 text too long/ : /^Drawn\.$/);
	}
});

it("keeps missing apart from zero, and takes a number written as text", () => {
	const visual = readVisual(bars([0, null, "3.5", "-2"])) as Chart;
	assert.deepEqual(visual.series[0]!.values, [0, null, 3.5, -2]);
});

it("shows what can't be drawn as a table, and says why", () => {
	const steps = (count: number) => Array.from({ length: count }, () => ({ text: "a" }));
	const compare = (options: number, cells: number) => ({
		kind: "compare",
		title: "x",
		options: Array(options).fill("o"),
		rows: [{ name: "r", cells: Array(cells).fill("1") }],
	});
	for (const [given, why] of [
		[samples.UNUSABLE, "not-numbers"],
		[bars([1, ""]), "not-numbers"],
		[bars([1, Number.NaN]), "not-numbers"],
		[bars([1, 1e300]), "not-numbers"],
		[bars([1, 1e-300]), "not-numbers"],
		[bars([1, 2, 3], { labels: ["a", "b"] }), "mismatch"],
		[bars(Array(LIMITS.bars + 1).fill(1)), "too-many"],
		[bars(Array(LIMITS.points + 1).fill(1), { kind: "line" }), "too-many"],
		[bars([1], { series: Array(5).fill({ name: "s", values: [1] }) }), "too-many"],
		[bars([null, null]), "nothing"],
		[{ kind: "bars", title: "x" }, "nothing"],
		[{ kind: "flow", title: "x" }, "nothing"],
		[{ kind: "flow", title: "x", steps: [{ text: "a", next: [{ to: 9 }] }] }, "bad-steps"],
		[{ kind: "flow", title: "x", steps: [{ text: "a", next: [{ to: 1.5 }] }] }, "bad-steps"],
		[{ kind: "flow", title: "x", steps: [{ text: "a" }, { text: "" }] }, "bad-steps"],
		[{ kind: "flow", title: "x", steps: steps(LIMITS.steps + 1) }, "too-many"],
		[compare(2, 1), "mismatch"],
		[compare(5, 5), "too-many"],
		[{ kind: "compare", title: "x", options: ["a", "b"], rows: [] }, "nothing"],
	] as const) {
		const visual = readVisual(given);
		assert.equal(visual.kind, "table", JSON.stringify(given).slice(0, 200));
		assert.equal((visual as Table).why, why, JSON.stringify(given).slice(0, 200));
		const fixable = ["mismatch", "not-numbers", "bad-steps"].includes(why);
		assert.match(
			wordsFor(visual),
			fixable
				? /^Not drawn, shown as a plain table: .+\. You may correct this and call once more; if this was that call, don't draw it again\.$/
				: /^Not drawn, shown as a plain table: .+\. Don't draw it again\.$/,
		);
	}
});

it("tells the agent where the fault is", () => {
	const two = [
		{ name: "Web", values: [1, 2] },
		{ name: "", values: [1] },
	];
	for (const [given, fault] of [
		[samples.UNUSABLE, 'value 2 of series 1 "Time", "35 to 40", is no number that can be drawn'],
		[{ kind: "line", labels: ["a", "b"], series: two }, "series 2 has 1 value for 2 labels"],
		[bars(Array(41).fill(1)), "41 bars, at most 40 are drawn"],
		[
			{ kind: "flow", steps: [{ text: "a", next: [{ to: 9 }] }, { text: "b" }] },
			"step 1 leads to 9, there are 2 steps",
		],
		[{ kind: "flow", steps: [{ text: "a" }, { text: "" }] }, "step 2 has no text"],
		[
			{ kind: "compare", options: ["a", "b"], rows: [{ name: "Cost", cells: ["1"] }] },
			'row "Cost" has 1 cell for 2 options',
		],
	] as const)
		assert.equal((readVisual(given) as Table).fault, fault);
});

it("tells the agent what was drawn otherwise than given", () => {
	assert.equal(
		wordsFor(readVisual({ ...samples.COMPARE, pick: 4, note: "x".repeat(200) })),
		"Drawn. pick 4 is no option, so none is marked. 1 text too long, cut short.",
	);
	const steps = [{ text: "a".repeat(300), note: "b".repeat(300) }];
	assert.equal(wordsFor(readVisual({ kind: "flow", title: "x", steps })), "Drawn. 2 texts too long, cut short.");
	assert.equal(wordsFor(readVisual({ ...samples.COMPARE, pick: null })), "Drawn.");
});

it("a table holds the data as it came, and counts what it leaves out", () => {
	const table = readVisual(samples.UNUSABLE) as Table;
	assert.deepEqual(table.head, ["", "Time (s)"]);
	assert.deepEqual(table.rows.slice(0, 2), [
		["Install", "48"],
		["Lint", "35 to 40"],
	]);
	const wide = readVisual({
		kind: "line",
		labels: Array(1000).fill("a"),
		series: Array(12).fill({ name: "s", values: Array(1000).fill(1) }),
	}) as Table;
	assert.deepEqual([wide.rows.length, wide.moreRows], [LIMITS.rows, 1000 - LIMITS.rows]);
	assert.deepEqual([wide.rows[0]!.length, wide.moreColumns], [LIMITS.columns, 13 - LIMITS.columns]);
	const flow = readVisual({ kind: "flow", steps: [{ text: "Ask", next: [{ to: 7, label: "yes" }] }] }) as Table;
	assert.deepEqual([flow.flow, flow.rows], [true, [["1", "Ask", "yes → 7"]]]);
	const noted = readVisual({
		kind: "flow",
		steps: [{ text: "Ask", note: "By mail", next: [{ to: 7 }] }, { text: "b" }],
	});
	assert.deepEqual((noted as Table).rows, [
		["1", "Ask", "By mail", "→ 7"],
		["2", "b", "", ""],
	]);
});

it("reads any shape at all without a throw", () => {
	const odd = [null, undefined, 3, "x", [], {}, { kind: 4 }, [null], [{ values: "no", next: [null], cells: 3 }]];
	for (const each of odd) assert.equal(typeof wordsFor(readVisual(each)), "string");
	for (const kind of ["bars", "line", "flow", "compare", "other"])
		for (const labels of odd)
			for (const series of odd) {
				const args = {
					kind,
					title: labels,
					labels,
					series,
					steps: series,
					options: labels,
					rows: series,
					pick: labels,
				};
				assert.equal(typeof wordsFor(readVisual(args)), "string");
			}
});

it("lets only short, plain text through", () => {
	assert.equal(plain("see https://bad.example/x?y=1 now", 100), "see https://bad.example/x?y=1 now", "as given");
	assert.equal(plain("postgres://db:5432", 100), "postgres://db:5432");
	assert.equal(plain("Data: 5 GB, file: notes, 10:30", 100), "Data: 5 GB, file: notes, 10:30", "words stay");
	assert.equal(plain("abc\u202egnp.exe\u200b x\ny", 100), "abc gnp.exe x y");
	assert.equal(plain("👩‍💻", 100), "👩‍💻");
	assert.equal(plain("<img src=x>", 100), "<img src=x>", "text, never markup");
	assert.equal(plain({ toString: () => "x" }, 100), "");
	assert.equal(Array.from(plain("😀".repeat(500), 10)).length, 10);
	const hostile = JSON.stringify(readVisual(samples.HOSTILE));
	assert.ok(hostile.length < 700);
	const { options } = readVisual({ ...samples.COMPARE, options: ["http://", "https://", "ws://"] }) as Compare;
	assert.deepEqual(options, ["http://", "https://", "ws://"]);
});

it("steps lead to the following one unless they say otherwise", () => {
	const { steps } = readVisual(samples.FLOW) as Flow;
	assert.deepEqual(steps[0]!.exits, [{ to: 1, label: "" }]);
	assert.deepEqual(steps[2]!.exits, []);
	assert.deepEqual(steps[6]!.exits[0], { to: 3, label: "no, try again" });
	assert.deepEqual(steps.at(-1)!.exits, []);
});

it("an empty cell is a missing one", () => {
	const { rows } = readVisual({
		kind: "compare",
		options: ["a", "b"],
		rows: [{ name: "r", cells: ["", "0"] }],
	}) as Compare;
	assert.deepEqual(rows[0]!.cells, [null, "0"]);
});

it("a pick that isn't there picks nothing", () => {
	for (const pick of [0, 4, -1, 1.5, "x", undefined])
		assert.equal((readVisual({ ...samples.COMPARE, pick }) as Compare).pick, undefined, String(pick));
	assert.equal((readVisual({ ...samples.COMPARE, pick: 2 }) as Compare).pick, 1);
});

it("says so when a text lost its end behind a run of spaces", () => {
	let cuts = 0;
	assert.equal(
		plain(`Cost${" ".repeat(400)}only with a contract`, 60, () => void cuts++),
		"Cost…",
	);
	assert.equal(cuts, 1);
	assert.equal(
		plain(`Cost${" ".repeat(400)}`, 60, () => void cuts++),
		"Cost",
	);
	assert.equal(cuts, 1, "nothing but spaces is nothing lost");
});

it("draws no step with more ways out than there can be steps", () => {
	const next = Array.from({ length: 5000 }, () => ({ to: 2, label: "again" }));
	const table = readVisual({ kind: "flow", title: "x", steps: [{ text: "a", next }, { text: "b" }] }) as Table;
	assert.deepEqual([table.kind, table.why], ["table", "too-many"]);
	assert.equal(table.fault, "step 1 has 5000 exits, at most 12 are drawn");
	assert.ok(JSON.stringify(table).length < 1000);
});

it("has one zero", () => {
	const { series } = readVisual(bars([-0, "-0", 1])) as Chart;
	assert.deepEqual(series[0]!.values, [0, 0, 1]);
});

it("gives a drawing's data as rows for a spreadsheet: its numbers as they are, missing ones empty", () => {
	const words = { step: "Step", text: "What happens", note: "Note", leadsTo: "Leads to" };
	const copied = (given: object) => tabbed(rowsOf(readVisual(given), words)).split("\n");
	assert.deepEqual(copied(samples.BARS).slice(0, 3), ["\tTime (s)", "Install\t48", "Lint\t35"]);
	assert.equal(copied(samples.BARS)[5], "Publish\t");
	assert.deepEqual(
		copied({ ...samples.BARS, series: [{ name: "", values: samples.BARS.series[0]!.values }] })[0],
		"\t(s)",
	);
	assert.equal(copied(samples.COMPARE)[3], "Several machines\tYes\tYes\t");
	assert.deepEqual(copied(samples.LOST_STEP), [
		"Step\tWhat happens\tNote\tLeads to",
		"1\tAsk\tBy mail\tyes → 7",
		"2\tWait\t\t",
	]);
	assert.equal(copied(samples.FLOW)[2], "2\tIs its signature valid?\t\tno → 3, yes → 4");
	assert.equal(copied(samples.FLOW)[4], "4\tWaits in the queue\t\t→ 5");
});

it("copies no formula a spreadsheet would run, and leaves signed numbers alone", () => {
	const cells = ["=HYPERLINK(1)", "@SUM(1)", "+1+cmd|x", "-5%", "-$5.20", "+3", "-"];
	const given = {
		kind: "compare",
		options: cells.map((_, at) => `o${at}`).slice(0, 4),
		rows: [
			{ name: "=a", cells: cells.slice(0, 4) },
			{ name: "b", cells: [...cells.slice(4), "x"] },
		],
	};
	const words = { step: "", text: "", note: "", leadsTo: "" };
	assert.deepEqual(
		tabbed(rowsOf(readVisual(given), words))
			.split("\n")
			.slice(1),
		["'=a\t'=HYPERLINK(1)\t'@SUM(1)\t'+1+cmd|x\t-5%", "b\t-$5.20\t+3\t-\tx"],
	);
});
