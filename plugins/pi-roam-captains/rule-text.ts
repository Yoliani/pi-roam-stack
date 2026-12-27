// A rules document as text: which rules say the same, and the one edit that adds or takes out a line. An edit replaces
// what stands there once, so what a person types meanwhile stays.

import { foldName, wordsOf } from "@earendil-works/pi-roam/v1";

type Edit = { readonly old: string; readonly new: string };

/** The lines that say something. */
export const linesOf = (markdown: string): string[] => markdown.split("\n").filter((line) => wordsOf(line).length > 0);

const plain = (text: string) => ` ${wordsOf(foldName(text)).join(" ")} `;

/** Whether two rules are the same words, whatever stands between them. */
export const isSame = (one: string, other: string): boolean => plain(one) === plain(other);

/** Whether `words` stand in `text` in that order, whatever stands between them. */
export const isIn = (words: string, text: string): boolean =>
	plain(words).trim() !== "" && plain(text).includes(plain(words));

/** Whether `said` is enough of message `text` to be a quote of it: three words, or all of it. */
export const saysEnough = (said: string, text: string): boolean => wordsOf(said).length >= 3 || isSame(said, text);

/** The words of a rule that tell it from others: none of the short ones, each cut so that its other endings match. */
const telling = (text: string) => [
	...new Set(
		wordsOf(foldName(text))
			.filter((word) => word.length > 2)
			.map((word) => word.slice(0, 6)),
	),
];

/** Whether two rules share at least half of the words of the shorter one: then they may say the same, or contradict each other. */
export function isAlike(one: string, other: string): boolean {
	const [few, many] = [telling(one), telling(other)].sort((a, b) => a.length - b.length) as [string[], string[]];
	const shared = few.filter((word) => many.some((each) => each.startsWith(word) || word.startsWith(each)));
	return isSame(one, other) || (shared.length > 0 && shared.length / few.length >= 0.5);
}

const isOnce = (text: string, part: string) => part !== "" && text.indexOf(part) === text.lastIndexOf(part);

/** `markdown`, which is not empty, with `line` at its end. */
export function withLine(markdown: string, line: string): Edit {
	let from = markdown.length - 1;
	while (from > 0 && !isOnce(markdown, markdown.slice(from))) from--;
	const old = markdown.slice(from);
	return { old, new: `${old}${old.endsWith("\n") ? "" : "\n"}${line}\n` };
}

/** `markdown` without the last line that is `line`, letter by letter; `undefined`: there is none. */
export function withoutLine(markdown: string, line: string): Edit | undefined {
	const lines = markdown.split("\n");
	const at = lines.findLastIndex((each) => each.replace(/\s+$/, "") === line);
	if (at === -1) return undefined;
	// With as many of the lines around it as make it the only such place.
	for (let around = 0; ; around++) {
		const [from, to] = [Math.max(0, at - around), Math.min(lines.length, at + 1 + around)];
		// The end of a line says where it ends: "- a" stands in "- ab" too.
		const isWhole = to === lines.length;
		const end = isWhole ? "" : "\n";
		const start = from === 0 ? "" : "\n";
		const old = `${start}${lines.slice(from, to).join("\n")}${end}`;
		if (!isOnce(markdown, old) && !(from === 0 && isWhole)) continue;
		const left = [...lines.slice(from, at), ...lines.slice(at + 1, to)];
		return { old, new: left.length === 0 ? start || "" : `${start}${left.join("\n")}${end}` };
	}
}
