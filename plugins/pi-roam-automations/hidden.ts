// Characters a text can hide words with, or change their order: a person who approves a text must see all of what the
// agent will read. Each is shown by its code. Joiners inside an emoji are left alone.

const HIDDEN = /\p{Default_Ignorable_Code_Point}|\p{Cc}|\p{Cf}|\p{Zl}|\p{Zp}|\u2800/gu;
const EMOJI = /\p{Extended_Pictographic}|\p{Emoji_Modifier}|\uFE0F/u;

type Part = { readonly kind: "text" | "hidden"; readonly text: string; readonly at: number };

/** `text` cut into what shows by itself and each hidden character, as `U+202E`. */
export function partsOf(text: string): Part[] {
	const parts: Part[] = [];
	let shown = 0;
	for (const { 0: char, index } of text.matchAll(HIDDEN)) {
		if (char === "\n" || char === "\t") continue;
		if (char === "\u200D" && joinsEmoji(text, index)) continue;
		// What draws the symbol before it in colour.
		if (char === "\uFE0F" && /\p{Emoji}$/u.test(text.slice(Math.max(0, index - 2), index))) continue;
		if (index > shown) parts.push({ kind: "text", text: text.slice(shown, index), at: shown });
		parts.push({ kind: "hidden", text: codeOf(char), at: index });
		shown = index + char.length;
	}
	if (shown < text.length) parts.push({ kind: "text", text: text.slice(shown), at: shown });
	return parts;
}

const joinsEmoji = (text: string, at: number) =>
	EMOJI.test([...text.slice(Math.max(0, at - 2), at)].at(-1) ?? "") &&
	EMOJI.test([...text.slice(at + 1, at + 3)][0] ?? "");

const codeOf = (char: string) => `U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`;

/** `text` with each hidden character written out, where only words can be shown. */
export const plainly = (text: string): string =>
	partsOf(text)
		.map(({ kind, text: part }) => (kind === "hidden" ? `[${part}]` : part))
		.join("");

export const hidesIn = (text: string): number => partsOf(text).filter(({ kind }) => kind === "hidden").length;
