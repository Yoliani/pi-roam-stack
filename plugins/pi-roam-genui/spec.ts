// What an agent composed, read into something safe to draw. The page reads a call's arguments with it to draw them, the
// worker to tell the agent what the person got. A model wrote them, maybe after reading a stranger's text, so nothing is
// trusted: only known parts with plain texts and finite numbers get through, each within a limit. What can't be drawn as
// it was asked comes out as `plain`: its content as readable lines, with the reason. Nothing is lost without saying so.

import { type Formula, readFormula } from "./formula.ts";
import { asksSecret } from "./secrets.ts";

export const LIMITS = {
	/** Parts in all, those inside others too. */
	parts: 60,
	/** Parts within parts: a table in a fold in a tab. */
	depth: 3,
	title: 120,
	/** A name, a label, a button. */
	name: 80,
	/** A cell, a note, a question, a step. */
	text: 400,
	unit: 16,
	/** A Markdown text, and a diagram's source. */
	markdown: 10_000,
	stats: 8,
	columns: 12,
	rows: 200,
	series: 4,
	bars: 40,
	points: 200,
	progress: 20,
	steps: 40,
	beside: 3,
	tabs: 8,
	options: 20,
	fields: 24,
	results: 8,
	buttons: 6,
	questions: 20,
	/** Lines of what isn't drawn. */
	lines: 80,
	/** Beyond these a double can't tell a number from its neighbours, nor a person read it. */
	largest: 1e15,
	smallest: 1e-12,
} as const;

export type Tone = "good" | "warn" | "bad" | "info";

/** Why a part shows as plain lines. */
export type Why = "unknown" | "incomplete" | "mismatch" | "too-deep";

export type Cell = {
	readonly text: string;
	/** Its number, for sorting and bars; a text such as "€4.90" has one too. */
	readonly value: number | null;
	readonly tone: Tone | undefined;
	/** A number as it was given: written in the reader's language. */
	readonly number: boolean;
};
export type Column = {
	readonly name: string;
	/** Every cell has a number: at the end of its column, sorted by it. */
	readonly numeric: boolean;
	readonly bar: boolean;
	/** Decimals of its numbers, the same all down the column. */
	readonly decimals: number;
};
export type Series = { readonly name: string; readonly values: readonly (number | null)[] };
export type StepState = "done" | "now" | "next" | "failed";
export type Option = { readonly name: string; readonly note: string; readonly pick: boolean };
export type FieldKind = "text" | "long" | "number" | "slider" | "date" | "one" | "many" | "yes";
export type Field = {
	readonly id: string;
	readonly label: string;
	readonly kind: FieldKind;
	readonly hint: string;
	readonly unit: string;
	readonly options: readonly string[];
	readonly min: number | undefined;
	readonly max: number | undefined;
	readonly step: number | undefined;
	readonly required: boolean;
	readonly start: FieldValue;
};
export type FieldValue = string | boolean | readonly string[];
export type Result = { readonly label: string; readonly unit: string; readonly formula: Formula };

type Placed = {
	/** Where it stands ("2.tabs.0.1"): what the person did in it is kept under this name. */
	readonly at: string;
};
export type TextPart = Placed & { readonly type: "text"; readonly text: string };
export type StatsPart = Placed & {
	readonly type: "stats";
	readonly stats: readonly {
		readonly label: string;
		readonly value: string;
		readonly note: string;
		readonly tone: Tone | undefined;
	}[];
};
export type TablePart = Placed & {
	readonly type: "table";
	readonly columns: readonly Column[];
	readonly rows: readonly (readonly Cell[])[];
	readonly more: number;
	/** The button for the rows a person ticks; "" for none. */
	readonly send: string;
	/** A chart's data that couldn't be drawn as one. */
	readonly instead: boolean;
};
export type ChartPart = Placed & {
	readonly type: "chart";
	readonly kind: "bars" | "stacked" | "line";
	readonly labels: readonly string[];
	readonly series: readonly Series[];
	readonly unit: string;
};
export type ProgressPart = Placed & {
	readonly type: "progress";
	readonly bars: readonly {
		readonly label: string;
		readonly value: number;
		readonly of: number;
		/** Out of a hundred: said as a percentage. */
		readonly percent: boolean;
		readonly note: string;
		readonly tone: Tone | undefined;
	}[];
};
export type StepsPart = Placed & {
	readonly type: "steps";
	readonly steps: readonly { readonly text: string; readonly note: string; readonly state: StepState | undefined }[];
};
export type NoticePart = Placed & {
	readonly type: "notice";
	readonly title: string;
	readonly text: string;
	readonly tone: Tone;
};
export type DiagramPart = Placed & { readonly type: "diagram"; readonly code: string };
export type ColumnsPart = Placed & { readonly type: "columns"; readonly columns: readonly (readonly Part[])[] };
export type TabsPart = Placed & {
	readonly type: "tabs";
	readonly tabs: readonly { readonly name: string; readonly items: readonly Part[] }[];
};
export type FoldPart = Placed & { readonly type: "fold"; readonly title: string; readonly items: readonly Part[] };
export type ChoicesPart = Placed & {
	readonly type: "choices";
	readonly question: string;
	readonly options: readonly Option[];
	readonly many: boolean;
	readonly send: string;
};
export type FormPart = Placed & {
	readonly type: "form";
	readonly fields: readonly Field[];
	readonly results: readonly Result[];
	/** Whether it goes to the agent; one with results may only calculate. */
	readonly sends: boolean;
	readonly send: string;
	/** Labels of the fields left out: they asked for a secret. */
	readonly secrets: readonly string[];
};
export type ActionsPart = Placed & { readonly type: "actions"; readonly buttons: readonly string[] };
export type QuizPart = Placed & {
	readonly type: "quiz";
	readonly questions: readonly {
		readonly question: string;
		readonly options: readonly string[];
		readonly answer: number;
		readonly note: string;
	}[];
};
export type PlainPart = Placed & {
	readonly type: "plain";
	readonly why: Why;
	readonly lines: readonly { readonly depth: number; readonly text: string }[];
};
export type Part =
	| TextPart
	| StatsPart
	| TablePart
	| ChartPart
	| ProgressPart
	| StepsPart
	| NoticePart
	| DiagramPart
	| ColumnsPart
	| TabsPart
	| FoldPart
	| ChoicesPart
	| FormPart
	| ActionsPart
	| QuizPart
	| PlainPart;

export type Composed = {
	readonly title: string;
	readonly panel: boolean;
	readonly items: readonly Part[];
	/** Parts left out because there were too many. */
	readonly left: number;
	/** What the agent is told came out otherwise than it asked. */
	readonly faults: readonly string[];
	/** Whether something in it waits for the person. */
	readonly asks: boolean;
};

type Bag = { readonly [key: string]: unknown };

const isBag = (value: unknown): value is Bag => typeof value === "object" && value !== null && !Array.isArray(value);
const bag = (value: unknown): Bag => (isBag(value) ? value : {});
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

/** Controls, and the marks that reorder or hide text. The joiners stay: emoji and some scripts need them. */
const HIDDEN = /[\p{Cc}\p{Cs}\u00ad\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]+/gu;
/** The same without the line break and the tab, which Markdown and code need. */
const HIDDEN_IN_LINES = /(?![\n\t])[\p{Cc}\p{Cs}\u00ad\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]/gu;

/** `value` as one plain line of at most `limit` characters; "" for what is no text or number. */
export function plain(value: unknown, limit: number, cut?: () => void): string {
	if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") return "";
	const whole = String(value);
	// Before the patterns run: a huge text costs them nothing.
	const text = whole
		.slice(0, limit * 4)
		.replace(HIDDEN, " ")
		.replace(/\s+/g, " ")
		.trim();
	const letters = Array.from(text);
	if (letters.length <= limit && whole.length <= limit * 4) return text;
	cut?.();
	return `${letters.slice(0, limit - 1).join("")}…`;
}

/** A number, also one written as text ("12.5"); `undefined` for anything else that isn't missing. */
function number(value: unknown): number | null | undefined {
	if (value === null || value === undefined || value === "") return null;
	const read = typeof value === "string" && /^\s*-?\d+(\.\d+)?\s*$/.test(value) ? Number(value) : value;
	if (typeof read !== "number") return undefined;
	const size = Math.abs(read);
	// Not `read`: it may be -0, which would show as "-0".
	if (size === 0) return 0;
	return size >= LIMITS.smallest && size <= LIMITS.largest ? read : undefined;
}

const finite = (value: unknown) => number(value) ?? undefined;

const TONES: ReadonlySet<unknown> = new Set(["good", "warn", "bad", "info"]);
const toneOf = (value: unknown) => (TONES.has(value) ? (value as Tone) : undefined);

/** The number in a cell's text, to sort by: "€4.90", "1,200 ms", "-3%". A date or a version has none. */
export function numberIn(text: string): number | null {
	const found =
		/^([+-]?)(?:[A-Z]{0,3}\p{Sc}|[A-Z]{3}(?=\s))?\s?([+-]?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s?[^\d.,:/-]{0,12}$/u.exec(
			text,
		);
	if (found === null) return null;
	const value = Number(`${found[3]!.replaceAll(",", "")}${found[4] ?? ""}`);
	return found[1] === "-" || found[2] === "-" ? -value : value;
}

const decimalsOf = (value: number) => Math.min(6, /\.(\d+)$/.exec(String(value))?.[1]?.length ?? 0);

/** One number of decimals for a whole column; money has two or none. */
function decimalsIn(cells: readonly Cell[], name: string): number {
	const most = Math.max(0, ...cells.map(({ number, value }) => (number ? decimalsOf(value!) : 0)));
	return most === 1 && /[$€£¥]|\b(EUR|USD|GBP)\b/.test(name) ? 2 : most;
}

/** Reads one call: counts its parts and what it had to change. */
class Reader {
	readonly faults: string[] = [];
	#cuts = 0;
	#parts = 0;
	left = 0;
	asks = false;
	readonly #cut = () => void this.#cuts++;

	text = (value: unknown, limit: number = LIMITS.text) => plain(value, limit, this.#cut);
	name = (value: unknown) => this.text(value, LIMITS.name);

	/** A text of several lines. */
	#lines(value: unknown): string {
		if (typeof value !== "string") return this.text(value);
		if (value.length > LIMITS.markdown) this.#cut();
		const text = value.slice(0, LIMITS.markdown).replace(/\r\n?/g, "\n").replace(HIDDEN_IN_LINES, "").trim();
		return value.length > LIMITS.markdown ? `${text}…` : text;
	}

	get notices(): readonly string[] {
		return [
			...this.faults,
			...(this.#cuts > 0 ? [`${counted(this.#cuts, "text")} too long, cut short`] : []),
			...(this.left > 0 ? [`more than ${LIMITS.parts} parts, ${this.left} left out`] : []),
		];
	}

	#fault(at: string, type: string, what: string): void {
		this.faults.push(`item ${at} (${type}): ${what}`);
	}

	/** The first `most` of `values`, saying that there were more. */
	#most<T>(at: string, type: string, values: readonly T[], most: number, what: string): readonly T[] {
		if (values.length <= most) return values;
		this.#fault(at, type, `${values.length} ${what}, the first ${most} shown`);
		return values.slice(0, most);
	}

	items(value: unknown, inside: string, depth: number): readonly Part[] {
		const given = Array.isArray(value) ? value : value === undefined ? [] : [value];
		const parts: Part[] = [];
		for (const [index, each] of given.entries()) {
			if (this.#parts >= LIMITS.parts) {
				this.left += given.length - index;
				break;
			}
			this.#parts++;
			const at = `${inside}${index + 1}`;
			const part = this.#part(each, at, depth);
			if (part !== undefined) parts.push(part);
		}
		return parts;
	}

	#part(value: unknown, at: string, depth: number): Part | undefined {
		// A bare text among the items is what it says.
		if (typeof value === "string") {
			const text = this.#lines(value);
			return text === "" ? undefined : { type: "text", at, text };
		}
		const given = bag(value);
		const type = this.name(given.type);
		const read = Object.hasOwn(this.#readers, type) ? this.#readers[type] : undefined;
		if (read === undefined) return this.#plain(at, type, given, "unknown", `no such type "${type}"`);
		return read(given, at, depth);
	}

	/** What isn't drawn, as lines a person can read. */
	#plain(at: string, type: string, given: unknown, why: Why, fault: string): PlainPart | undefined {
		this.#fault(at, type || "?", `${fault}; its content shows as plain lines`);
		const lines = linesOf(given);
		return lines.length === 0 ? undefined : { type: "plain", at, why, lines };
	}

	/** The parts within a part, unless they are too deep. */
	#within(value: unknown, at: string, depth: number): readonly Part[] {
		if (depth < LIMITS.depth) return this.items(value, `${at}.`, depth + 1);
		const plain = this.#plain(at, "nested", value, "too-deep", `more than ${LIMITS.depth} parts deep`);
		return plain === undefined ? [] : [{ ...plain, at: `${at}.1` }];
	}

	readonly #readers: Readonly<Record<string, (given: Bag, at: string, depth: number) => Part | undefined>> = {
		text: (given, at) => {
			const text = this.#lines(given.text ?? given.content);
			return text === ""
				? this.#plain(at, "text", rest(given), "incomplete", "no text")
				: { type: "text", at, text };
		},

		stats: (given, at) => {
			const stats = this.#most(at, "stats", list(given.stats ?? given.items), LIMITS.stats, "stats").flatMap(
				(each) => {
					const { label, value, note, tone } = bag(each);
					const read = {
						label: this.name(label),
						value: this.name(value),
						note: this.text(note),
						tone: toneOf(tone),
					};
					return read.value === "" ? [] : [read];
				},
			);
			if (stats.length === 0) return this.#plain(at, "stats", rest(given), "incomplete", "no stats with a value");
			return { type: "stats", at, stats };
		},

		table: (given, at) => this.#table(given, at),

		chart: (given, at) => this.#chart(given, at),

		progress: (given, at) => {
			const all = Array.isArray(given.bars) ? given.bars : [given];
			const bars = this.#most(at, "progress", all, LIMITS.progress, "bars").flatMap((each) => {
				const { label, value, of, note, tone } = bag(each);
				const most = finite(of) ?? 100;
				const now = finite(value);
				if (now === undefined || most <= 0) return [];
				return {
					label: this.name(label),
					value: now,
					of: most,
					percent: finite(of) === undefined,
					note: this.text(note),
					tone: toneOf(tone),
				};
			});
			if (bars.length < all.length && all.length <= LIMITS.progress)
				return this.#plain(at, "progress", rest(given), "incomplete", "a bar has no number as its value");
			return { type: "progress", at, bars };
		},

		steps: (given, at) => {
			const all = list(given.steps ?? given.items);
			const steps = this.#most(at, "steps", all, LIMITS.steps, "steps").flatMap((each) => {
				const { text, note, state } = bag(typeof each === "string" ? { text: each } : each);
				const read = { text: this.text(text), note: this.text(note), state: stateOf(state) };
				return read.text === "" ? [] : [read];
			});
			if (steps.length === 0) return this.#plain(at, "steps", rest(given), "incomplete", "no steps with a text");
			return { type: "steps", at, steps };
		},

		notice: (given, at) => {
			const title = this.text(given.title);
			const text = this.#lines(given.text ?? given.content);
			if (title === "" && text === "") return this.#plain(at, "notice", rest(given), "incomplete", "no text");
			return { type: "notice", at, title, text, tone: toneOf(given.tone) ?? "info" };
		},

		diagram: (given, at) => {
			const code = this.#lines(given.code)
				.replace(/^```\w*\n/, "")
				.replace(/\n```$/, "");
			return code === ""
				? this.#plain(at, "diagram", rest(given), "incomplete", "no code")
				: { type: "diagram", at, code };
		},

		columns: (given, at, depth) => {
			const all = this.#most(at, "columns", list(given.columns), LIMITS.beside, "columns");
			const columns = all.map((each, index) =>
				this.#within(isBag(each) && Array.isArray(each.items) ? each.items : each, `${at}.${index + 1}`, depth),
			);
			if (columns.every((each) => each.length === 0))
				return this.#plain(at, "columns", rest(given), "incomplete", "nothing in its columns");
			return { type: "columns", at, columns };
		},

		tabs: (given, at, depth) => {
			const names = new Set<string>();
			const tabs = this.#most(at, "tabs", list(given.tabs), LIMITS.tabs, "tabs").map((each, index) => {
				const given = this.name(bag(each).name);
				const name = given === "" ? `${index + 1}` : names.has(given) ? `${given} ${index + 1}` : given;
				names.add(name);
				return { name, items: this.#within(bag(each).items, `${at}.${index + 1}`, depth) };
			});
			if (tabs.length === 0) return this.#plain(at, "tabs", rest(given), "incomplete", "no tabs");
			return { type: "tabs", at, tabs };
		},

		fold: (given, at, depth) => {
			const items = this.#within(given.items, at, depth);
			const title = this.text(given.title);
			if (title === "" || items.length === 0)
				return this.#plain(at, "fold", rest(given), "incomplete", "no title or nothing in it");
			return { type: "fold", at, title, items };
		},

		choices: (given, at) => {
			const all = this.#most(at, "choices", list(given.options), LIMITS.options, "options");
			const options = distinct(
				all.map((each) => {
					const { name, label, note, pick } = bag(typeof each === "string" ? { name: each } : each);
					return { name: this.text(name ?? label), note: this.text(note), pick: pick === true };
				}),
				({ name }) => name,
			);
			if (options.length === 0)
				return this.#plain(at, "choices", rest(given), "incomplete", "no options with a name");
			this.asks = true;
			return {
				type: "choices",
				at,
				question: this.text(given.question),
				options,
				many: given.many === true,
				send: this.name(given.send),
			};
		},

		form: (given, at) => this.#form(given, at),

		actions: (given, at) => {
			const all = this.#most(at, "actions", list(given.buttons), LIMITS.buttons, "buttons");
			const buttons = distinct(
				all.map((each) => this.name(isBag(each) ? each.label : each)),
				(name) => name,
			);
			if (buttons.length === 0) return this.#plain(at, "actions", rest(given), "incomplete", "no buttons");
			this.asks = true;
			return { type: "actions", at, buttons };
		},

		quiz: (given, at) => {
			const all = this.#most(at, "quiz", list(given.questions), LIMITS.questions, "questions");
			const questions = all.flatMap((each) => {
				const { question, options, answer, why } = bag(each);
				const read = list(options)
					.slice(0, LIMITS.options)
					.map((option) => this.text(option));
				const right = Number(answer) - 1;
				return read.length < 2 || read[right] === undefined
					? []
					: [{ question: this.text(question), options: read, answer: right, note: this.text(why) }];
			});
			if (questions.length < all.length || all.length === 0)
				return this.#plain(
					at,
					"quiz",
					rest(given),
					"incomplete",
					"a question lacks options or its answer's number",
				);
			this.asks = true;
			return { type: "quiz", at, questions };
		},
	};

	#table(given: Bag, at: string, instead = false): Part | undefined {
		const all = list(given.rows);
		const names = list(given.columns).map((each) => this.name(isBag(each) ? each.name : each));
		// A row may come as an object by its columns' names.
		const rows = all.slice(0, LIMITS.rows).map((row) => (isBag(row) ? names.map((name) => row[name]) : list(row)));
		const width = Math.max(names.length, ...rows.map((row) => row.length));
		if (rows.length === 0 || width === 0) return this.#plain(at, "table", rest(given), "incomplete", "no rows");
		const uneven = rows.findIndex((row) => names.length > 0 && row.length !== names.length);
		if (uneven >= 0)
			this.#fault(
				at,
				"table",
				`row ${uneven + 1} has ${counted(rows[uneven]!.length, "cell")} for ${names.length} columns`,
			);
		if (width > LIMITS.columns) this.#fault(at, "table", `${width} columns, the first ${LIMITS.columns} shown`);
		if (all.length > LIMITS.rows) this.#fault(at, "table", `${all.length} rows, the first ${LIMITS.rows} shown`);
		const columns = Array.from({ length: Math.min(width, LIMITS.columns) }, (_, column) => column);
		const cells = rows.map((row) => columns.map((column) => this.#cell(row[column])));
		const bars = new Set(list(given.bars).map((each) => this.name(each)));
		const send = this.name(given.send);
		if (send !== "") this.asks = true;
		return {
			type: "table",
			at,
			columns: columns.map((column) => {
				const filled = cells.map((row) => row[column]!).filter(({ text }) => text !== "");
				const numeric = filled.length > 0 && filled.every(({ value }) => value !== null);
				return {
					name: names[column] ?? "",
					numeric,
					bar: numeric && filled.every(({ value }) => value! >= 0) && bars.has(names[column] ?? ""),
					decimals: decimalsIn(filled, names[column] ?? ""),
				};
			}),
			rows: cells,
			more: all.length - rows.length,
			send,
			instead,
		};
	}

	#cell(value: unknown): Cell {
		const { text, tone } = isBag(value) ? value : { text: value, tone: undefined };
		const read = this.text(text);
		const exact = typeof text === "number" ? finite(text) : undefined;
		return {
			text: read,
			value: exact ?? numberIn(read),
			number: exact !== undefined,
			tone: toneOf(tone),
		};
	}

	#chart(given: Bag, at: string): Part | undefined {
		const labels = list(given.labels);
		const kind = given.kind === "line" || given.kind === "stacked" ? given.kind : "bars";
		const raw = list(given.series).map((each) => ({
			name: this.name(bag(each).name),
			values: Array.isArray(each) ? each : list(bag(each).values),
		}));
		// Numbers that make no chart are still a table.
		const instead = (what: string) => {
			this.#fault(at, "chart", `${what}; shown as a table`);
			const count = Math.max(labels.length, ...raw.map(({ values }) => values.length));
			return this.#table(
				{
					columns: ["", ...raw.map(({ name }) => name)],
					rows: Array.from({ length: count }, (_, row) => [
						labels[row] ?? row + 1,
						...raw.map(({ values }) => values[row]),
					]),
				},
				at,
				true,
			);
		};
		if (raw.every(({ values }) => values.every((value) => value === null)))
			return this.#plain(at, "chart", rest(given), "incomplete", "no values");
		const uneven = raw.findIndex(({ values }) => values.length !== labels.length);
		if (uneven >= 0)
			return instead(
				`series ${uneven + 1} has ${counted(raw[uneven]!.values.length, "value")} for ${counted(labels.length, "label")}`,
			);
		const series = raw.map(({ name, values }, index) => ({
			name: name || (raw.length > 1 ? `${index + 1}` : ""),
			values: values.map(number),
		}));
		if (series.some(({ values }) => values.includes(undefined))) return instead("a value is no number");
		if (series.length > LIMITS.series) return instead(`${series.length} series, at most ${LIMITS.series} are drawn`);
		const most = kind === "line" ? LIMITS.points : LIMITS.bars / (kind === "bars" ? series.length : 1);
		if (labels.length > most) return instead(`${labels.length} labels, too many to read`);
		if (kind === "stacked" && series.some(({ values }) => values.some((value) => value! < 0)))
			return instead("stacked values can't be below zero");
		return {
			type: "chart",
			at,
			// One point is no line.
			kind: kind === "line" && labels.length === 1 ? "bars" : kind,
			labels: labels.map((label, index) => this.name(label) || `${index + 1}`),
			// Cast: no value is `undefined`, checked above.
			series: series as readonly Series[],
			unit: this.text(given.unit, LIMITS.unit),
		};
	}

	#form(given: Bag, at: string): Part | undefined {
		const secrets: string[] = [];
		const all = this.#most(at, "form", list(given.fields), LIMITS.fields, "fields");
		const fields = distinct(
			all.flatMap((each, index) => {
				const read = this.#field(bag(each), index);
				if (read === undefined) return [];
				const typed = read.kind === "text" || read.kind === "long" || read.kind === "number";
				if (typed && asksSecret(read.label, read.id, read.hint)) {
					secrets.push(read.label);
					return [];
				}
				return [read];
			}),
			({ id }) => id,
		);
		if (secrets.length > 0)
			this.#fault(at, "form", `"${secrets.join('", "')}" left out: a form never asks for passwords, keys or codes`);
		if (fields.length === 0 && secrets.length === 0)
			return this.#plain(at, "form", rest(given), "incomplete", "no fields with a label");
		const numeric = new Set(fields.filter(({ kind }) => kind === "number" || kind === "slider").map(({ id }) => id));
		const results = this.#most(at, "form", list(given.results), LIMITS.results, "results").flatMap((each) => {
			const { label, formula, unit } = bag(each);
			const read = typeof formula === "string" ? readFormula(formula) : undefined;
			const lost = read?.ids.find((id) => !numeric.has(id));
			if (read === undefined || lost !== undefined) {
				const why = read === undefined ? "is no sum" : `names "${lost}", which is no number field's id`;
				this.#fault(at, "form", `the formula of "${this.name(label)}" ${why}; left out`);
				return [];
			}
			return [{ label: this.name(label), unit: this.text(unit, LIMITS.unit), formula: read }];
		});
		const send = this.name(given.send);
		// Fields that neither calculate nor go anywhere would be a dead end.
		const sends = fields.length > 0 && (send !== "" || results.length === 0);
		if (sends) this.asks = true;
		return { type: "form", at, fields, results, sends, send, secrets };
	}

	#field(given: Bag, index: number): Field | undefined {
		const label = this.text(given.label);
		if (label === "") return undefined;
		const options = distinct(
			list(given.options)
				.slice(0, LIMITS.options)
				.map((each) => this.name(isBag(each) ? (each.name ?? each.label) : each)),
			(name) => name,
		);
		let kind = KINDS.has(given.kind) ? (given.kind as FieldKind) : options.length > 0 ? "one" : "text";
		if ((kind === "one" || kind === "many") && options.length === 0) kind = "text";
		let [min, max] = [finite(given.min), finite(given.max)];
		if (min !== undefined && max !== undefined && min > max) [min, max] = [max, min];
		if (kind === "slider") {
			min ??= 0;
			max ??= Math.max(100, min + 100);
			if (min === max) kind = "number";
		}
		const step = finite(given.step);
		const field = {
			id: this.name(given.id) || `field ${index + 1}`,
			label,
			kind,
			hint: this.text(given.hint),
			unit: this.text(given.unit, LIMITS.unit),
			options,
			min,
			max,
			step: step !== undefined && step > 0 ? step : undefined,
			required: given.required === true,
		};
		return { ...field, start: startOf(field, given.value) };
	}
}

const KINDS: ReadonlySet<unknown> = new Set(["text", "long", "number", "slider", "date", "one", "many", "yes"]);

function startOf({ kind, options, min }: Omit<Field, "start">, value: unknown): FieldValue {
	switch (kind) {
		case "yes":
			return value === true;
		case "many":
			return list(value)
				.map((each) => plain(each, LIMITS.name))
				.filter((each) => options.includes(each));
		case "one": {
			const given = plain(value, LIMITS.name);
			return options.includes(given) ? given : "";
		}
		case "number":
			return finite(value) === undefined ? "" : String(finite(value));
		case "slider":
			return String(finite(value) ?? min ?? 0);
		case "date":
			return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : "";
		default:
			return plain(value, LIMITS.text);
	}
}

const STATES: Readonly<Record<string, StepState>> = {
	done: "done",
	now: "now",
	next: "next",
	failed: "failed",
};
const stateOf = (value: unknown) =>
	typeof value === "string" && Object.hasOwn(STATES, value) ? STATES[value] : undefined;

const counted = (count: number, what: string) => `${count} ${what}${count === 1 ? "" : "s"}`;

/** `values` without empty names and repeats: a repeated one couldn't be told apart in an answer. */
function distinct<T>(values: readonly T[], nameOf: (value: T) => string): readonly T[] {
	const seen = new Set([""]);
	return values.filter((value) => !seen.has(nameOf(value)) && seen.add(nameOf(value)));
}

function rest({ type: _type, ...given }: Bag): Bag {
	return given;
}

/** Anything as lines: a name with its value, and what is inside it one step in. */
export function linesOf(value: unknown): PlainPart["lines"] {
	const lines: { depth: number; text: string }[] = [];
	const add = (name: string, each: unknown, depth: number, inList = false): void => {
		if (lines.length >= LIMITS.lines) return;
		if (typeof each !== "object" || each === null) {
			const text = plain(each, LIMITS.text);
			if (text !== "") lines.push({ depth, text: name === "" ? text : `${name}: ${text}` });
			return;
		}
		// Deeper than anyone reads, and than a call of ours goes.
		if (depth > 6) return;
		const inner = Object.entries(each);
		// A row of short values reads best on one line.
		if (Array.isArray(each) && each.every((cell) => typeof cell !== "object" || cell === null)) {
			const text = plain(each.map((cell) => plain(cell, LIMITS.name) || "–").join(" · "), LIMITS.text);
			if (each.length > 0) lines.push({ depth, text: name === "" ? text : `${name}: ${text}` });
			return;
		}
		if (name !== "") lines.push({ depth, text: `${name}:` });
		for (const [at, [key, within]] of inner.entries()) {
			// Each thing of a list begins with a dot, so where one ends and the next begins shows.
			const own = Array.isArray(each) ? "" : `${inList && at === 0 ? "• " : ""}${plain(key, LIMITS.name)}`;
			add(own, within, name === "" ? depth : depth + 1, Array.isArray(each));
		}
	};
	add("", value, 0);
	return lines;
}

export function readComposed(args: unknown): Composed {
	const given = bag(args);
	const reader = new Reader();
	const title = reader.text(given.title, LIMITS.title);
	const items = reader.items(given.items, "", 1);
	return {
		title,
		panel: given.panel === true,
		items,
		left: reader.left,
		faults: reader.notices,
		asks: reader.asks,
	};
}
