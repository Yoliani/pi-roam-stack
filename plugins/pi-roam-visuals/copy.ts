// A drawing's data as text for a spreadsheet or a document: a line per row, a tab between its cells.

import { exitWords, type Step, type Visual } from "./visual.ts";

/** The headings of a flow's columns, in the reader's language. */
export type FlowWords = {
	readonly step: string;
	readonly text: string;
	readonly note: string;
	readonly leadsTo: string;
};

type Rows = readonly (readonly (string | number | null)[])[];

/** `visual`'s data as rows, its headings first; numbers as they are, with their unit in the heading. */
export function rowsOf(visual: Visual, words: FlowWords): Rows {
	switch (visual.kind) {
		case "bars":
		case "line": {
			const { labels, series, unit } = visual;
			return [
				["", ...series.map(({ name }) => (unit === "" ? name : `${name} (${unit})`.trim()))],
				...labels.map((label, at) => [label, ...series.map(({ values }) => values[at]!)]),
			];
		}
		case "flow":
			return [[words.step, words.text, words.note, words.leadsTo], ...visual.steps.map(stepRow)];
		case "compare":
			return [["", ...visual.options], ...visual.rows.map(({ name, cells }) => [name, ...cells])];
		case "table":
			if (!visual.flow) return visual.head.length === 0 ? visual.rows : [visual.head, ...visual.rows];
			return [
				[words.step, words.text, ...(visual.rows[0]?.length === 4 ? [words.note] : []), words.leadsTo],
				...visual.rows,
			];
	}
}

const stepRow = ({ text, note, exits }: Step, at: number) => [at + 1, text, note, exits.map(exitWords).join(", ")];

/** Text a spreadsheet would run as a formula; a signed number ("-5%", "+3") is none. */
const FORMULA = /^[=+\-@](?!\p{Sc}?[\d.,\s]*%?$)/u;

/** `rows` as text. An agent's texts hold no tab or line break (`plain`), so none breaks a row. */
export const tabbed = (rows: Rows) =>
	rows.map((row) => row.map((cell) => (typeof cell === "string" ? inert(cell) : (cell ?? ""))).join("\t")).join("\n");

/** Maybe a stranger's text: the leading `'` makes a spreadsheet take it as text. */
const inert = (text: string) => (FORMULA.test(text) ? `'${text}` : text);
