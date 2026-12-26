// What gets through of what an agent wrote, and what becomes of the rest.
import assert from "node:assert/strict";
import { it } from "node:test";
import {
	type ChartPart,
	type FormPart,
	LIMITS,
	numberIn,
	type Part,
	plain,
	readComposed,
	type TablePart,
} from "../spec.ts";
import * as samples from "./samples.ts";

const only = <T extends Part>(item: unknown): { part: T; faults: readonly string[] } => {
	const { items, faults } = readComposed({ items: [item] });
	assert.equal(items.length, 1);
	return { part: items[0] as T, faults };
};
const lines = (part: Part) => (part.type === "plain" ? part.lines.map(({ text }) => text) : assert.fail(part.type));

it("reads every sample as it was meant", () => {
	const { BROKEN, ...good } = samples;
	for (const [name, sample] of Object.entries(good)) {
		const { items, faults } = readComposed(sample);
		assert.deepEqual(faults, [], name);
		assert.deepEqual(
			items.map(({ type }) => type),
			sample.items.map(({ type }) => type),
			name,
		);
	}
	assert.equal(readComposed(BROKEN).faults.length, 3);
});

it("anything at all can come in, and nothing throws", () => {
	for (const args of [
		undefined,
		null,
		1,
		"x",
		[],
		{ items: 3 },
		{ items: [null, 1, [], {}, { type: 7 }, { type: "toString" }] },
	])
		readComposed(args);
	for (const type of "text stats table chart progress steps notice diagram columns tabs fold choices form actions quiz".split(
		" ",
	))
		for (const junk of [null, 1, "x", [], [null], [[]], [{}], { a: 1 }])
			readComposed({
				items: [
					Object.fromEntries([
						["type", type],
						...[
							"text",
							"stats",
							"rows",
							"columns",
							"series",
							"labels",
							"bars",
							"steps",
							"title",
							"code",
							"tabs",
							"items",
							"options",
							"fields",
							"results",
							"buttons",
							"questions",
						].map((key) => [key, junk]),
					]),
				],
			});
});

it("a part it doesn't know shows its content, with the reason for the agent", () => {
	const { part, faults } = only({ type: "map", places: [{ name: "Shop", at: [52, 4] }] });
	assert.deepEqual(lines(part), ["type: map", "places:", "• name: Shop", "at: 52 · 4"]);
	assert.deepEqual(faults, ['item 1 (map): no such type "map"; its content shows as plain lines']);
});

it("numbers that make no chart become a table, keeping every value", () => {
	const chart = (more: object) =>
		only<TablePart>({ type: "chart", labels: ["a", "b"], series: [{ name: "n", values: [1, 2] }], ...more });
	assert.equal(chart({}).part.type as string, "chart");
	const uneven = chart({ series: [{ name: "n", values: [1, 2, 3] }] });
	assert.equal(uneven.part.instead, true);
	assert.deepEqual(
		uneven.part.rows.map((row) => row.map(({ text }) => text)),
		[
			["a", "1"],
			["b", "2"],
			["3", "3"],
		],
	);
	assert.match(uneven.faults[0]!, /series 1 has 3 values for 2 labels; shown as a table/);
	assert.equal(chart({ series: [{ values: [1, "about 2"] }] }).part.type, "table");
	assert.equal(chart({ kind: "stacked", series: [{ values: [1, -2] }] }).part.type, "table");
	assert.equal(chart({ series: [{ values: [1, 1e300] }] }).part.type, "table");
});

it("missing is null, never zero", () => {
	const { part } = only<ChartPart>({
		type: "chart",
		kind: "line",
		labels: ["a", "b", "c"],
		series: [{ values: [1, null, "3"] }],
	});
	assert.deepEqual(part.series[0]!.values, [1, null, 3]);
});

it("a table's columns know their numbers", () => {
	const { part, faults } = only<TablePart>({
		type: "table",
		columns: ["Name", "Price (€)", "Took", "Version", "Load"],
		bars: ["Load", "Name"],
		rows: [
			["a", 4.9, "1,200 ms", "1.10.2", 5],
			["b", 10, "80 ms", "1.9", null],
		],
	});
	assert.deepEqual(faults, []);
	assert.deepEqual(
		part.columns.map(({ numeric }) => numeric),
		[false, true, true, false, true],
	);
	assert.deepEqual(
		part.columns.map(({ bar }) => bar),
		[false, false, false, false, true],
	);
	assert.equal(part.columns[1]!.decimals, 2, "money has two decimals or none");
	assert.equal(part.rows[0]![2]!.value, 1200);
	assert.equal(part.rows[1]![4]!.text, "");
});

it("an uneven row is filled up, and the agent hears of it", () => {
	const { part, faults } = only<TablePart>({
		type: "table",
		columns: ["a", "b"],
		rows: [["1"], ["1", "2", "3"], { a: "x", b: "y" }],
	});
	assert.deepEqual(
		part.rows.map((row) => row.map(({ text }) => text)),
		[
			["1", "", ""],
			["1", "2", "3"],
			["x", "y", ""],
		],
	);
	assert.deepEqual(faults, ["item 1 (table): row 1 has 1 cell for 2 columns"]);
});

it("the number in a text", () => {
	for (const [text, value] of [
		["€4.90", 4.9],
		["-3%", -3],
		["+12.5 %", 12.5],
		["-$1,200.50", -1200.5],
		["1,200 ms", 1200],
		["42", 42],
	] as const)
		assert.equal(numberIn(text), value, text);
	for (const text of ["2026-01-02", "10:30", "1.2.3", "v2", "3 of 4", "", "about 9", "1-2 days"])
		assert.equal(numberIn(text), null, text);
});

it("limits: parts, depth, rows, texts", () => {
	const many = readComposed({ items: Array.from({ length: 80 }, () => ({ type: "text", text: "x" })) });
	assert.equal(many.items.length, LIMITS.parts);
	assert.equal(many.left, 20);
	let nested: object = { type: "text", text: "the deepest" };
	for (let at = 0; at < 50; at++) nested = { type: "fold", title: `level ${at}`, items: [nested] };
	const deep = JSON.stringify(readComposed({ items: [nested] }));
	assert.match(deep, /"why":"too-deep"/);
	assert.ok(deep.length < 3000);
	const long = only<TablePart>({ type: "table", rows: Array.from({ length: 1000 }, (_, at) => [at]) });
	assert.equal(long.part.rows.length, LIMITS.rows);
	assert.equal(long.part.more, 800);
	assert.equal(plain("x".repeat(1e6), 10), "xxxxxxxxx…");
	assert.equal(plain("a\u202eb\u0000c", 10), "a b c", "marks that hide or turn text are gone");
});

it("a form never shows a field for a secret", () => {
	const form = (...labels: string[]) =>
		only<FormPart>({ type: "form", send: "Go", fields: [{ label: "Name" }, ...labels.map((label) => ({ label }))] });
	const { part, faults } = form("Password", "API key", "Contraseña");
	assert.deepEqual(
		part.fields.map(({ label }) => label),
		["Name"],
	);
	assert.deepEqual(part.secrets, ["Password", "API key", "Contraseña"]);
	assert.match(faults[0]!, /never asks for passwords, keys or codes/);
	const none = only<FormPart>({ type: "form", fields: [{ label: "Your PIN", kind: "number" }] }).part;
	assert.deepEqual([none.fields.length, none.sends], [0, false], "nothing left to send");
});

it("a form's fields: what doesn't fit becomes something one can fill in", () => {
	const { part } = only<FormPart>({
		type: "form",
		fields: [
			{ label: "A", kind: "one" },
			{ label: "B", options: ["x", "x", "y"], value: "z" },
			{ label: "C", kind: "slider", min: 9, max: 3, value: 4 },
			{ label: "D", kind: "slider", min: 2, max: 2 },
			{ label: "E", kind: "password" },
			{ kind: "text" },
			{ label: "F", kind: "date", value: "tomorrow" },
		],
	});
	assert.deepEqual(
		part.fields.map(({ kind }) => kind),
		["text", "one", "slider", "number", "text", "date"],
	);
	assert.deepEqual(part.fields[1]!.options, ["x", "y"]);
	assert.equal(part.fields[1]!.start, "");
	assert.deepEqual([part.fields[2]!.min, part.fields[2]!.max], [3, 9]);
	assert.equal(part.fields[5]!.start, "");
	assert.equal(part.sends, true, "without results it has to go somewhere");
});

it("a result's formula knows only the form's number fields", () => {
	const { part, faults } = only<FormPart>({
		type: "form",
		fields: [
			{ id: "price", label: "Price", kind: "number" },
			{ id: "name", label: "Name" },
		],
		results: [
			{ label: "Twice", formula: "price * 2" },
			{ label: "Lost", formula: "price * months" },
			{ label: "Text", formula: "name + 1" },
			{ label: "Code", formula: "alert(1)" },
		],
	});
	assert.deepEqual(
		part.results.map(({ label }) => label),
		["Twice"],
	);
	assert.equal(part.sends, false, "it only calculates");
	assert.equal(faults.length, 3);
	assert.match(faults[0]!, /names "months", which is no number field's id/);
});

it("says whether it waits for the person", () => {
	assert.equal(readComposed(samples.SHIPPING).asks, true);
	assert.equal(readComposed(samples.WHAT_IF).asks, false);
	assert.equal(readComposed(samples.CHARTS).asks, false);
});
