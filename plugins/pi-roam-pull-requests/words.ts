// The words that changed within a changed line: each removed line is paired with the added line it became, by order and
// likeness, and the words the two don't share are marked. Lines stay where the patch has them.

import type { DiffRow } from "./patch.ts";

/** Where a line's changed words are: from (included) to (not included), in order. */
export type Marks = readonly (readonly [from: number, to: number])[];

/** Longer lines stay unmarked: mostly made by machines. */
const LONGEST = 500;
/** Two lines are one line changed when they share at least this part of their text. */
const ALIKE = 0.5;
/** A block's removed times added lines, above which its lines are not paired. */
const PAIRS = 2_500;
/** How many comparisons of words a file may take; its lines after that stay unmarked. */
const WORK = 10_000_000;

/** The marks of a file's rows, by row; none for a row without. */
export function changedWords(rows: readonly DiffRow[]): ReadonlyMap<number, Marks> {
	const marks = new Map<number, Marks>();
	let work = WORK;
	for (let at = 0; at < rows.length && work > 0; ) {
		const removed = run(rows, at, "remove");
		const added = run(rows, at + removed.length, "add");
		at += Math.max(1, removed.length + added.length);
		if (removed.length === 0 || added.length === 0 || removed.length * added.length > PAIRS) continue;
		for (const [was, now] of paired(removed, added)) {
			work -= was.words.length * now.words.length;
			if (work < 0) break;
			const [before, after] = differing(was.words, now.words);
			if (before.length > 0) marks.set(was.row, before);
			if (after.length > 0) marks.set(now.row, after);
		}
	}
	return marks;
}

type Line = { readonly row: number; readonly words: readonly string[]; readonly count: ReadonlyMap<string, number> };

/** The rows of `kind` from `at` on, without a gap. */
function run(rows: readonly DiffRow[], at: number, kind: DiffRow["kind"]): Line[] {
	const lines: Line[] = [];
	for (let row = at; rows[row]?.kind === kind; row++) {
		const { text } = rows[row]!;
		const words = text.length > LONGEST ? [] : (text.match(/[\p{L}\p{M}\p{N}_]+|\s+|[^\p{L}\p{M}\p{N}_\s]/gu) ?? []);
		const count = new Map<string, number>();
		for (const word of words) if (word.trim() !== "") count.set(word, (count.get(word) ?? 0) + 1);
		lines.push({ row, words, count });
	}
	return lines;
}

/** Removed and added lines that are one line changed, in order: the pairs that are most alike together. */
function paired(removed: readonly Line[], added: readonly Line[]): (readonly [Line, Line])[] {
	const like = removed.map((was) => added.map((now) => likeness(was, now)));
	// `best[i][j]`: the most the lines from `i` and from `j` on can be alike.
	const best = Array.from({ length: removed.length + 1 }, () => new Array<number>(added.length + 1).fill(0));
	const pair = (i: number, j: number) => (like[i]![j]! < ALIKE ? 0 : like[i]![j]! + best[i + 1]![j + 1]!);
	for (let i = removed.length - 1; i >= 0; i--)
		for (let j = added.length - 1; j >= 0; j--)
			best[i]![j] = Math.max(pair(i, j), best[i + 1]![j]!, best[i]![j + 1]!);
	const pairs: (readonly [Line, Line])[] = [];
	for (let i = 0, j = 0; i < removed.length && j < added.length; ) {
		if (best[i]![j]! === 0) break;
		if (best[i]![j] === pair(i, j)) pairs.push([removed[i++]!, added[j++]!]);
		else if (best[i]![j] === best[i + 1]![j]) i++;
		else j++;
	}
	return pairs;
}

/** The part of two lines' text that both have, spaces aside: 1 when they have the same words. */
function likeness(a: Line, b: Line): number {
	let shared = 0;
	let all = 0;
	for (const [word, times] of a.count) {
		all += word.length * times;
		shared += word.length * Math.min(times, b.count.get(word) ?? 0);
	}
	for (const [word, times] of b.count) all += word.length * times;
	return all === 0 ? 0 : (2 * shared) / all;
}

/** Where `was` and `now` differ, by their longest common row of words. */
function differing(was: readonly string[], now: readonly string[]): [Marks, Marks] {
	const wide = now.length + 1;
	const common = new Uint16Array((was.length + 1) * wide);
	for (let i = was.length - 1; i >= 0; i--)
		for (let j = now.length - 1; j >= 0; j--)
			common[i * wide + j] =
				was[i] === now[j]
					? common[(i + 1) * wide + j + 1]! + 1
					: Math.max(common[(i + 1) * wide + j]!, common[i * wide + j + 1]!);
	const before: [number, number][] = [];
	const after: [number, number][] = [];
	let [i, j, from, to] = [0, 0, 0, 0];
	while (i < was.length || j < now.length) {
		if (i < was.length && was[i] === now[j]) {
			from += was[i++]!.length;
			to += now[j++]!.length;
		} else if (j === now.length || (i < was.length && common[(i + 1) * wide + j]! >= common[i * wide + j + 1]!)) {
			from = mark(before, from, was[i++]!);
		} else to = mark(after, to, now[j++]!);
	}
	return [joined(before, was.join("")), joined(after, now.join(""))];
}

/** Marks `word`, which starts at `from`; answers where it ends. */
function mark(marks: [number, number][], from: number, word: string): number {
	const to = from + word.length;
	const last = marks.at(-1);
	if (last?.[1] === from) last[1] = to;
	else marks.push([from, to]);
	return to;
}

/** Marks with only a sign or a space between them are one: `a.b` to `c.d` changed as a whole. */
function joined(marks: readonly [number, number][], text: string): Marks {
	const whole: [number, number][] = [];
	for (const [from, to] of marks) {
		const last = whole.at(-1);
		if (last !== undefined && from - last[1] <= 2 && !/[\p{L}\p{N}]/u.test(text.slice(last[1], from))) last[1] = to;
		else whole.push([from, to]);
	}
	return whole;
}
