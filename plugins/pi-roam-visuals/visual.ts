// What an agent gave to draw, read into something safe to draw. The page reads a call's arguments with it to draw them,
// the worker to tell the agent what the person got. A model wrote them, maybe after reading a stranger's text, so
// nothing is trusted: only plain text and finite numbers get through, each within a limit. Data that can't be drawn
// honestly comes out as a table with its reason, never as an error.

export const LIMITS = {
	title: 120,
	/** A label, a series, an option or a criterion. */
	name: 60,
	/** A cell, a step or a note. */
	text: 140,
	unit: 16,
	/** Bars in all: labels times series. */
	bars: 40,
	points: 120,
	series: 4,
	steps: 12,
	options: 4,
	criteria: 12,
	/** Of the table for what isn't drawn. */
	rows: 40,
	columns: 10,
	/** Beyond these a double can't tell a number from its neighbours, nor a person read it in a chart. */
	largest: 1e15,
	smallest: 1e-12,
} as const;

/** Why data is not drawn as it was asked. */
export type Why = "mismatch" | "not-numbers" | "too-many" | "bad-steps" | "nothing";

type Head = { readonly title: string; readonly note: string };
export type Series = { readonly name: string; readonly values: readonly (number | null)[] };
export type Chart = Head & {
	readonly kind: "bars" | "line";
	readonly unit: string;
	readonly labels: readonly string[];
	readonly series: readonly Series[];
};
/** Where a step leads: `to` is a step's index. */
export type Exit = { readonly to: number; readonly label: string };
export type Step = { readonly text: string; readonly note: string; readonly exits: readonly Exit[] };
export type Flow = Head & { readonly kind: "flow"; readonly steps: readonly Step[] };
export type Compare = Head & {
	readonly kind: "compare";
	readonly options: readonly string[];
	readonly rows: readonly { readonly name: string; readonly cells: readonly (string | null)[] }[];
	/** The recommended option's index. */
	readonly pick: number | undefined;
};
export type Table = Head & {
	readonly kind: "table";
	readonly why: Why;
	readonly head: readonly string[];
	/** Each row's name, then its cells. */
	readonly rows: readonly (readonly (string | null)[])[];
	readonly moreRows: number;
	readonly moreColumns: number;
};
export type Visual = Chart | Flow | Compare | Table;

type Bag = { readonly [key: string]: unknown };

const bag = (value: unknown): Bag =>
	typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Bag) : {};
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

/** What makes a text an address a browser would follow: without it the rest is only words. */
const SCHEME = /[a-z][a-z0-9+.-]*:\/\/|\b(?:javascript|mailto|data):(?=\S)/gi;
/** Controls, and the marks that reorder or hide text. The joiners stay: emoji and some scripts need them. */
const HIDDEN = /[\p{Cc}\p{Cs}\u00ad\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]+/gu;

/** `value` as one plain line of at most `limit` characters; "" for what is no text or number. */
export function plain(value: unknown, limit: number): string {
	if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") return "";
	const text = String(value)
		// Before the patterns run: a huge text costs them nothing.
		.slice(0, limit * 4)
		.replace(HIDDEN, " ")
		.replace(SCHEME, "")
		.replace(/\s+/g, " ")
		.trim();
	const letters = Array.from(text);
	return letters.length > limit ? `${letters.slice(0, limit - 1).join("")}…` : text;
}

const name = (value: unknown, at: number) => plain(value, LIMITS.name) || `${at + 1}`;
/** A cell as text; `null` for one not given. */
const cell = (value: unknown) => plain(value, LIMITS.text) || null;

export function readVisual(args: unknown): Visual {
	const given = bag(args);
	const head: Head = { title: plain(given.title, LIMITS.title), note: plain(given.note, LIMITS.text) };
	if (given.kind === "flow") return readFlow(head, given);
	if (given.kind === "compare") return readCompare(head, given);
	return readChart(head, given.kind === "line" ? "line" : "bars", given);
}

/** A number, also one written as text ("12.5"); `undefined` for anything else that isn't missing. */
function number(value: unknown): number | null | undefined {
	if (value === null) return null;
	const read = typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : value;
	if (typeof read !== "number") return undefined;
	const size = Math.abs(read);
	return size === 0 || (size >= LIMITS.smallest && size <= LIMITS.largest) ? read : undefined;
}

function readChart(head: Head, kind: "bars" | "line", given: Bag): Visual {
	const labels = list(given.labels);
	const raw = list(given.series).map((each) => ({
		name: plain(bag(each).name, LIMITS.name),
		values: list(bag(each).values),
	}));
	const unit = plain(given.unit, LIMITS.unit);
	const instead = (why: Why) => {
		const count = Math.max(labels.length, ...raw.map(({ values }) => values.length));
		return table(
			head,
			why,
			raw.map((each) => (unit === "" ? each.name : `${each.name} (${unit})`.trim())),
			Array.from({ length: Math.min(count, LIMITS.rows) }, (_, at) => [
				name(labels[at], at),
				...raw.map(({ values }) => cell(values[at])),
			]),
			count,
		);
	};
	const series = raw.map((each, at) => ({
		name: raw.length > 1 ? name(each.name, at) : each.name,
		values: each.values.map(number),
	}));
	const all = series.flatMap(({ values }) => values);
	if (all.every((value) => value === null)) return instead("nothing");
	if (series.some(({ values }) => values.length !== labels.length)) return instead("mismatch");
	if (all.includes(undefined)) return instead("not-numbers");
	const fits = kind === "line" ? labels.length <= LIMITS.points : all.length <= LIMITS.bars;
	if (series.length > LIMITS.series || !fits) return instead("too-many");
	return {
		...head,
		// One point is no line.
		kind: labels.length === 1 ? "bars" : kind,
		unit,
		labels: labels.map(name),
		// Cast: no value is `undefined`, checked above.
		series: series as readonly Series[],
	};
}

function readFlow(head: Head, given: Bag): Visual {
	const raw = list(given.steps);
	const steps = raw.map((step, at): Step => {
		const next = bag(step).next;
		const following = at + 1 < raw.length ? [{ to: at + 1, label: "" }] : [];
		return {
			text: plain(typeof step === "string" ? step : bag(step).text, LIMITS.text),
			note: plain(bag(step).note, LIMITS.text),
			// The agent counts steps from 1, as people see them.
			exits: Array.isArray(next)
				? next.map((each) => ({ to: Number(bag(each).to) - 1, label: plain(bag(each).label, LIMITS.name) }))
				: following,
		};
	});
	const instead = (why: Why) =>
		table(
			head,
			why,
			[],
			steps.map((step, at) => [`${at + 1}`, step.text || null, step.exits.map(exitWords).join(", ")]),
		);
	if (steps.every(({ text }) => text === "")) return table(head, "nothing", [], []);
	if (steps.length > LIMITS.steps) return instead("too-many");
	const whole = steps.every(({ text, exits }) => text !== "" && exits.every(({ to }) => steps[to] !== undefined));
	return whole ? { ...head, kind: "flow", steps } : instead("bad-steps");
}

/** An exit as its step says it: "yes → 4". */
export const exitWords = ({ to, label }: Exit) => `${label} → ${to + 1}`.trim();

function readCompare(head: Head, given: Bag): Visual {
	const options = list(given.options).map(name);
	const rows = list(given.rows).map((row, at) => ({
		name: name(bag(row).name, at),
		cells: list(bag(row).cells).map(cell),
	}));
	const instead = (why: Why) =>
		table(
			head,
			why,
			options,
			rows.map((row) => [row.name, ...row.cells]),
		);
	if (rows.every(({ cells }) => cells.every((value) => value === null))) return instead("nothing");
	if (rows.some(({ cells }) => cells.length !== options.length)) return instead("mismatch");
	if (options.length > LIMITS.options || rows.length > LIMITS.criteria) return instead("too-many");
	const pick = Number(given.pick) - 1;
	return { ...head, kind: "compare", options, rows, pick: options[pick] === undefined ? undefined : pick };
}

/** The data as it came: `names` head the columns after the rows' names, `count` is how many rows there were. */
function table(head: Head, why: Why, names: readonly string[], rows: Table["rows"], count = rows.length): Table {
	const width = Math.max(names.length + 1, ...rows.map((row) => row.length));
	const columns = Math.min(width, LIMITS.columns);
	const shown = rows.slice(0, LIMITS.rows);
	return {
		...head,
		kind: "table",
		why,
		head:
			names.length === 0 ? [] : Array.from({ length: columns }, (_, at) => (at === 0 ? "" : (names[at - 1] ?? ""))),
		rows: shown.map((row) => Array.from({ length: columns }, (_, at) => row[at] ?? null)),
		moreRows: count - shown.length,
		moreColumns: width - columns,
	};
}

const WHY: { readonly [why in Why]: string } = {
	mismatch: "the rows and columns don't match in number",
	"not-numbers": "a value is not a number",
	"too-many": "too much to draw",
	"bad-steps": "a step is empty or leads to no step",
	nothing: "no data",
};

/** What the agent is told: how the person sees it. It has the data already, in its own call. */
export function wordsFor(visual: Visual): string {
	if (visual.kind !== "table") return "Drawn.";
	return `Not drawn, shown as a plain table: ${WHY[visual.why]}. Don't draw it again.`;
}
