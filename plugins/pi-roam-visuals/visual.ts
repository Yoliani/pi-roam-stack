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

type Head = {
	readonly title: string;
	readonly note: string;
	/** What the agent is told was drawn otherwise than it gave it. */
	readonly notices: string[];
};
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
	/** Where the fault is, for the agent: "step 1 leads to 9, there are 2 steps". */
	readonly fault: string;
	/** Whether its rows are a flow's steps: number, text, a note where one has any, where it leads. */
	readonly flow: boolean;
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

/** Controls, and the marks that reorder or hide text. The joiners stay: emoji and some scripts need them. */
const HIDDEN = /[\p{Cc}\p{Cs}\u00ad\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]+/gu;
/** Anything a reader sees: neither hidden nor a space. */
const SEEN = /[^\s\p{Cc}\p{Cs}\u00ad\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]/u;

/**
 * `value` as one plain line of at most `limit` characters; "" for what is no text or number. `cut` is called for one that
 * was longer. An address stays as it was given: the page draws texts, never links.
 */
export function plain(value: unknown, limit: number, cut?: () => void): string {
	if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") return "";
	const whole = String(value);
	// Before the patterns run: a huge text costs them nothing.
	const end = limit * 4;
	const text = whole.slice(0, end).replace(HIDDEN, " ").replace(/\s+/g, " ").trim();
	const letters = Array.from(text);
	if (letters.length <= limit && !SEEN.test(whole.slice(end))) return text;
	cut?.();
	return `${letters.slice(0, limit - 1).join("")}…`;
}

/** Reads one call's texts and counts those it shortened. */
class Texts {
	cuts = 0;
	readonly #cut = () => void this.cuts++;
	plain = (value: unknown, limit: number) => plain(value, limit, this.#cut);
	name = (value: unknown, at: number) => this.plain(value, LIMITS.name) || `${at + 1}`;
	/** A cell as text; `null` for one not given. */
	cell = (value: unknown) => this.plain(value, LIMITS.text) || null;
}

export function readVisual(args: unknown): Visual {
	const given = bag(args);
	const texts = new Texts();
	const head: Head = {
		title: texts.plain(given.title, LIMITS.title),
		note: texts.plain(given.note, LIMITS.text),
		notices: [],
	};
	const visual = readKind(head, given, texts);
	if (texts.cuts > 0) head.notices.push(`${counted(texts.cuts, "text")} too long, cut short.`);
	return visual;
}

function readKind(head: Head, given: Bag, texts: Texts): Visual {
	if (given.kind === "flow") return readFlow(head, given, texts);
	if (given.kind === "compare") return readCompare(head, given, texts);
	return readChart(head, given.kind === "line" ? "line" : "bars", given, texts);
}

const counted = (count: number, what: string) => `${count} ${what}${count === 1 ? "" : "s"}`;

/** A number, also one written as text ("12.5"); `undefined` for anything else that isn't missing. */
function number(value: unknown): number | null | undefined {
	if (value === null) return null;
	const read = typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : value;
	if (typeof read !== "number") return undefined;
	const size = Math.abs(read);
	// Not `read`: it may be -0, which would show as "-0".
	if (size === 0) return 0;
	return size >= LIMITS.smallest && size <= LIMITS.largest ? read : undefined;
}

function readChart(head: Head, kind: "bars" | "line", given: Bag, texts: Texts): Visual {
	const labels = list(given.labels);
	const raw = list(given.series).map((each) => ({
		name: texts.plain(bag(each).name, LIMITS.name),
		values: list(bag(each).values),
	}));
	const unit = texts.plain(given.unit, LIMITS.unit);
	const instead = (why: Why, fault: string) => {
		const count = Math.max(labels.length, ...raw.map(({ values }) => values.length));
		return table(head, {
			why,
			fault,
			names: raw.map((each) => (unit === "" ? each.name : `${each.name} (${unit})`.trim())),
			rows: Array.from({ length: Math.min(count, LIMITS.rows) }, (_, at) => [
				texts.name(labels[at], at),
				...raw.map(({ values }) => texts.cell(values[at])),
			]),
			count,
		});
	};
	const series = raw.map((each, at) => ({
		name: raw.length > 1 ? each.name || `${at + 1}` : each.name,
		values: each.values.map(number),
	}));
	const all = series.flatMap(({ values }) => values);
	if (all.every((value) => value === null)) return instead("nothing", "no data");
	const called = (at: number) => `series ${at + 1}${raw[at]!.name === "" ? "" : ` "${raw[at]!.name}"`}`;
	const uneven = series.findIndex(({ values }) => values.length !== labels.length);
	if (uneven >= 0) {
		const values = counted(series[uneven]!.values.length, "value");
		return instead("mismatch", `${called(uneven)} has ${values} for ${counted(labels.length, "label")}`);
	}
	const odd = series.findIndex(({ values }) => values.includes(undefined));
	if (odd >= 0) {
		const at = series[odd]!.values.indexOf(undefined);
		const value = plain(raw[odd]!.values[at], LIMITS.name);
		return instead("not-numbers", `value ${at + 1} of ${called(odd)}, "${value}", is no number that can be drawn`);
	}
	if (series.length > LIMITS.series)
		return instead("too-many", `${series.length} series, at most ${LIMITS.series} are drawn`);
	if (kind === "line" && labels.length > LIMITS.points)
		return instead("too-many", `${labels.length} points, at most ${LIMITS.points} are drawn`);
	if (kind === "bars" && all.length > LIMITS.bars)
		return instead("too-many", `${all.length} bars, at most ${LIMITS.bars} are drawn`);
	return {
		...head,
		// One point is no line.
		kind: labels.length === 1 ? "bars" : kind,
		unit,
		labels: labels.map(texts.name),
		// Cast: no value is `undefined`, checked above.
		series: series as readonly Series[],
	};
}

function readFlow(head: Head, given: Bag, texts: Texts): Visual {
	const raw = list(given.steps);
	const steps = raw.map((step, at): Step => {
		const next = bag(step).next;
		const following = at + 1 < raw.length ? [{ to: at + 1, label: "" }] : [];
		return {
			text: texts.plain(typeof step === "string" ? step : bag(step).text, LIMITS.text),
			note: texts.plain(bag(step).note, LIMITS.text),
			// The agent counts steps from 1, as people see them.
			exits: Array.isArray(next)
				? next.map((each) => ({
						to: Number(bag(each).to) - 1,
						label: texts.plain(bag(each).label, LIMITS.name),
					}))
				: following,
		};
	});
	if (steps.every(({ text }) => text === "")) return table(head, { why: "nothing", fault: "no data", rows: [] });
	const noted = steps.some(({ note }) => note !== "");
	const instead = (why: Why, fault: string) =>
		table(head, {
			why,
			fault,
			flow: true,
			rows: steps.map(({ text, note, exits }, at) => [
				`${at + 1}`,
				text || null,
				...(noted ? [note] : []),
				exits.slice(0, LIMITS.steps).map(exitWords).join(", "),
			]),
		});
	if (steps.length > LIMITS.steps)
		return instead("too-many", `${steps.length} steps, at most ${LIMITS.steps} are drawn`);
	const crowded = steps.findIndex(({ exits }) => exits.length > LIMITS.steps);
	if (crowded >= 0) {
		const exits = `${steps[crowded]!.exits.length} exits, at most ${LIMITS.steps} are drawn`;
		return instead("too-many", `step ${crowded + 1} has ${exits}`);
	}
	const empty = steps.findIndex(({ text }) => text === "");
	if (empty >= 0) return instead("bad-steps", `step ${empty + 1} has no text`);
	for (const [at, { exits }] of steps.entries()) {
		const lost = exits.find(({ to }) => steps[to] === undefined);
		if (lost !== undefined) {
			const there = steps.length === 1 ? "there is 1 step" : `there are ${steps.length} steps`;
			return instead("bad-steps", `step ${at + 1} leads to ${lost.to + 1}, ${there}`);
		}
	}
	return { ...head, kind: "flow", steps };
}

/** An exit as its step says it: "yes → 4". */
export const exitWords = ({ to, label }: Exit) => `${label} → ${to + 1}`.trim();

function readCompare(head: Head, given: Bag, texts: Texts): Visual {
	const options = list(given.options).map(texts.name);
	const rows = list(given.rows).map((row, at) => ({
		name: texts.name(bag(row).name, at),
		cells: list(bag(row).cells).map(texts.cell),
	}));
	const instead = (why: Why, fault: string) =>
		table(head, { why, fault, names: options, rows: rows.map((row) => [row.name, ...row.cells]) });
	if (rows.every(({ cells }) => cells.every((value) => value === null))) return instead("nothing", "no data");
	const uneven = rows.find(({ cells }) => cells.length !== options.length);
	if (uneven !== undefined) {
		const cells = counted(uneven.cells.length, "cell");
		return instead("mismatch", `row "${uneven.name}" has ${cells} for ${counted(options.length, "option")}`);
	}
	if (options.length > LIMITS.options)
		return instead("too-many", `${options.length} options, at most ${LIMITS.options} are drawn`);
	if (rows.length > LIMITS.criteria)
		return instead("too-many", `${rows.length} rows, at most ${LIMITS.criteria} are drawn`);
	const pick = Number(given.pick) - 1;
	const picked = options[pick] !== undefined;
	if (!picked && given.pick !== undefined && given.pick !== null)
		head.notices.push(`pick ${plain(given.pick, LIMITS.name)} is no option, so none is marked.`);
	return { ...head, kind: "compare", options, rows, pick: picked ? pick : undefined };
}

type Rest = {
	readonly why: Why;
	readonly fault: string;
	readonly flow?: boolean;
	/** They head the columns after the rows' names. */
	readonly names?: readonly string[];
	readonly rows: Table["rows"];
	/** How many rows there were. */
	readonly count?: number;
};

/** The data as it came. */
function table(head: Head, { why, fault, flow = false, names = [], rows, count = rows.length }: Rest): Table {
	const width = Math.max(names.length + 1, ...rows.map((row) => row.length));
	const columns = Math.min(width, LIMITS.columns);
	const shown = rows.slice(0, LIMITS.rows);
	return {
		...head,
		kind: "table",
		why,
		fault,
		flow,
		head:
			names.length === 0 ? [] : Array.from({ length: columns }, (_, at) => (at === 0 ? "" : (names[at - 1] ?? ""))),
		rows: shown.map((row) => Array.from({ length: columns }, (_, at) => row[at] ?? null)),
		moreRows: count - shown.length,
		moreColumns: width - columns,
	};
}

/** What one corrected call may fix; the rest is not to be drawn at all. */
const CORRECTABLE: ReadonlySet<Why> = new Set(["mismatch", "not-numbers", "bad-steps"]);

/** What the agent is told: how the person sees it. It has the data already, in its own call. */
export function wordsFor(visual: Visual): string {
	if (visual.kind !== "table") return ["Drawn.", ...visual.notices].join(" ");
	const next = CORRECTABLE.has(visual.why)
		? "You may correct this and call once more; if this was that call, don't draw it again."
		: "Don't draw it again.";
	return `Not drawn, shown as a plain table: ${visual.fault}. ${next}`;
}
