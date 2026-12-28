// Hides the keys a command was given in what it printed (`docs/threat-model.md`, "Hiding values in output"). A value is
// looked for in the forms programs print it in. From each form every run of 12 characters counts, so one line or a cut
// piece of a longer key is found too; a shorter form is looked for whole. Spaces, line breaks, letter case and
// characters no one sees are ignored on both sides, which finds a value that was wrapped, spaced or changed in case.

import { setImmediate as turn } from "node:timers/promises";
import { FRAME, UNSEEN, VALUE_MIN } from "./rules.ts";

export type Hidden = { readonly name: string; readonly value: string };

/** How many characters in a row of a value are enough to hide them. */
export const RUN = 12;

/** How many characters are read in one go: other work of the server goes on in between. */
const AT_ONCE = 16_384;

/** What is looked for of one key: runs of its longer forms, and by their length its shorter ones. */
type Sought = { readonly runs: Set<string>; readonly whole: Map<number, Set<string>> };

/** `text` with every key of `keys` hidden, and without the terminal's control characters. */
export async function hide(text: string, keys: readonly Hidden[]): Promise<string> {
	const shown = plain(text);
	/** For each character of `shown`, the key it belongs to: its index in `keys` and one more, 0 for none. */
	const owner = new Uint8Array(shown.length);
	const sought: Sought[] = [];
	for (const { value } of keys) sought.push(await soughtOf(value));
	const packed = pack(shown);
	await find(packed, sought, owner);
	// Programs differ in which characters they write in other signs, so those are read back instead of guessed.
	for (const { signs, read } of WRITINGS)
		if (packed.text.search(signs) !== -1) await find(decoded(packed, signs, read), sought, owner);
	let out = "";
	for (let at = 0; at < shown.length; ) {
		const key = owner[at]!;
		let end = at + 1;
		while (end < shown.length && owner[end] === key) end++;
		out += key === 0 ? shown.slice(at, end) : `[hidden ${keys[key - 1]!.name}]`;
		at = end;
	}
	return out;
}

/** A text without its spaces, in one case, and where in the text shown each of its characters begins and ends. */
type Packed = { readonly text: string; readonly from: ArrayLike<number>; readonly to: ArrayLike<number> };

/** Marks in `owner` what of `packed` belongs to a key. */
async function find({ text, from, to }: Packed, sought: readonly Sought[], owner: Uint8Array): Promise<void> {
	const mark = (start: number, length: number, key: number) => {
		const end = to[start + length - 1]!;
		for (let at = from[start]!; at < end; at++) if (owner[at] === 0) owner[at] = key + 1;
	};
	let last = -1;
	for (let at = 0; at < text.length; at++) {
		if (at % AT_ONCE === AT_ONCE - 1) await turn();
		if (at + RUN <= text.length) {
			const run = text.slice(at, at + RUN);
			// Two keys may share a run: it belongs to the one it goes on from.
			if (last === -1 || !sought[last]!.runs.has(run)) last = sought.findIndex(({ runs }) => runs.has(run));
			if (last !== -1) mark(at, RUN, last);
		}
		for (const [key, { whole }] of sought.entries())
			for (const [length, forms] of whole)
				if (at + length <= text.length && forms.has(text.slice(at, at + length))) mark(at, length, key);
	}
}

/** A character, or none, and the place after what stands for it. */
type Read = { readonly char: string; readonly end: number };

/** The ways of writing a character in other signs: how they look in a packed text, and what they stand for. */
const WRITINGS: readonly { readonly signs: RegExp; readonly read: (signs: string) => readonly Read[] }[] = [
	// An address: `%2f`, and a plus, which is itself or a space.
	{ signs: /(?:%[0-9a-f]{2})+/g, read: ofAddress },
	{ signs: /(?:%[0-9a-f]{2})+|\+/g, read: (signs) => (signs === "+" ? [{ char: "", end: 1 }] : ofAddress(signs)) },
	// HTML: `&#x3d;`, `&#61;`, `&equals;`.
	{ signs: /&(?:#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z]{2,8});?/g, read: whole(ofHtml) },
	// JSON and the strings of most languages: `\\u003d`, `\\x3d`, `\\"`.
	{ signs: /\\(?:u[0-9a-f]{4}|x[0-9a-f]{2}|["'\\/nrtbf])/g, read: whole(ofString) },
];

function whole(read: (signs: string) => string): (signs: string) => readonly Read[] {
	return (signs) => [{ char: read(signs), end: signs.length }];
}

/** Character by character, so that each knows where it stood. */
function ofAddress(signs: string): readonly Read[] {
	const bytes = Buffer.from(signs.replaceAll("%", ""), "hex");
	const all: Read[] = [];
	for (let at = 0; at < bytes.length; ) {
		const first = bytes[at]!;
		const size = first < 0xc0 ? 1 : first < 0xe0 ? 2 : first < 0xf0 ? 3 : 4;
		const end = Math.min(at + size, bytes.length);
		all.push({ char: bytes.toString("utf8", at, end), end: 3 * end });
		at = end;
	}
	return all;
}

/** The names HTML has for ASCII's signs, in small letters as in a packed text. */
const NAMED: Readonly<Record<string, string>> = {
	...{ excl: "!", quot: '"', num: "#", dollar: "$", percnt: "%", amp: "&", apos: "'", lpar: "(", rpar: ")" },
	...{ ast: "*", plus: "+", comma: ",", period: ".", sol: "/", colon: ":", semi: ";", lt: "<", equals: "=" },
	...{ gt: ">", quest: "?", commat: "@", lsqb: "[", lbrack: "[", bsol: "\\", rsqb: "]", rbrack: "]", hat: "^" },
	...{ lowbar: "_", grave: "`", lbrace: "{", lcub: "{", verbar: "|", vert: "|", rbrace: "}", rcub: "}" },
	...{ nbsp: " ", tab: " ", newline: " " },
};
const ACCENTS: Readonly<Record<string, string>> = {
	...{
		acute: "\u0301",
		grave: "\u0300",
		circ: "\u0302",
		uml: "\u0308",
		tilde: "\u0303",
		cedil: "\u0327",
		ring: "\u030a",
	},
};

function ofHtml(signs: string): string {
	const name = signs.replace(/^&|;$/g, "");
	if (name.startsWith("#")) {
		const code = name.startsWith("#x") ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
		return code <= 0x10ffff ? String.fromCodePoint(code) : signs;
	}
	const accent = ACCENTS[name.slice(1)];
	return NAMED[name] ?? (accent === undefined ? signs : `${name[0]}${accent}`.normalize("NFC"));
}

function ofString(signs: string): string {
	const code = /^\\[ux]([0-9a-f]+)$/.exec(signs)?.[1];
	if (code !== undefined) return String.fromCharCode(Number.parseInt(code, 16));
	return /[nrtbf]/.test(signs) ? "" : signs.slice(1);
}

/** `packed` with each of `signs` read as the characters it stands for. */
function decoded({ text, from, to }: Packed, signs: RegExp, read: (signs: string) => readonly Read[]): Packed {
	const starts: number[] = [];
	const ends: number[] = [];
	const pieces: string[] = [];
	let done = 0;
	const keep = (until: number) => {
		for (let at = done; at < until; at++) {
			starts.push(from[at]!);
			ends.push(to[at]!);
		}
		pieces.push(text.slice(done, until));
	};
	for (const { 0: match, index } of text.matchAll(signs)) {
		keep(index);
		done = index + match.length;
		let begin = 0;
		for (const { char, end } of read(match)) {
			const piece = folded(char).replace(/\s/g, "");
			for (let unit = 0; unit < piece.length; unit++) {
				starts.push(from[index + begin]!);
				ends.push(to[index + end - 1]!);
			}
			pieces.push(piece);
			begin = end;
		}
	}
	keep(text.length);
	return { text: pieces.join(""), from: starts, to: ends };
}

async function soughtOf(value: string): Promise<Sought> {
	const runs = new Set<string>();
	const whole = new Map<number, Set<string>>();
	// A shorter value is not saved any more; one from before is still looked for as it is, in both of its Unicode forms.
	const itself = new Set(writingsOf(value).map((each) => pack(plain(each)).text));
	for (const form of formsOf(value)) {
		const { text } = pack(plain(form));
		if (text === "" || (text.length < VALUE_MIN && !itself.has(text))) continue;
		if (text.length < RUN) whole.set(text.length, (whole.get(text.length) ?? new Set()).add(text));
		for (let at = 0; at + RUN <= text.length; at++) {
			runs.add(text.slice(at, at + RUN));
			if (at % AT_ONCE === AT_ONCE - 1) await turn();
		}
	}
	return { runs, whole };
}

/** What a terminal takes as a command after its introducer: `[31m`, `(B`, `7`. */
const COMMAND = /(?:\[|(?<=\u009b))[0-?]*[ -/]*[@-~]|[()*+#%][0-~]|[78=>]/y;
/** What begins any of them. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: they are what is looked for.
const INTRODUCER = /[\u001b\u009b\u009d]/g;
/** What ends a terminal's title or link: a bell, or the string terminator. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: they are what is looked for.
const STRING_END = /\u0007|\u001b\\|\u009c/g;

/**
 * `text` without a terminal's commands, in one pass whatever it holds: Node's `stripVTControlCharacters` looks through
 * all of the rest at each title or link that is begun and never ended, which takes seconds. Such a beginning alone goes.
 */
function withoutControls(text: string): string {
	const pieces: string[] = [];
	let done = 0;
	/** The next end of a string from where it was last looked for; past the text once there is none. */
	let ending = { from: -1, to: -1 };
	for (const { 0: sign, index } of text.matchAll(INTRODUCER)) {
		if (index < done) continue;
		pieces.push(text.slice(done, index));
		done = index + 1;
		const string = sign === "\u009d" || (sign === "\u001b" && text[done] === "]");
		if (string) {
			if (sign === "\u001b") done++;
			if (ending.from < done) {
				STRING_END.lastIndex = done;
				const end = STRING_END.exec(text);
				ending = end === null ? { from: text.length, to: -1 } : { from: end.index, to: STRING_END.lastIndex };
			}
			if (ending.to !== -1) done = ending.to;
			continue;
		}
		COMMAND.lastIndex = done;
		if (COMMAND.test(text)) done = COMMAND.lastIndex;
	}
	pieces.push(text.slice(done));
	return pieces.join("");
}

/** `text` as a chat shows it: no colours or cursor moves, and nothing no one sees, which would part a value. */
function plain(text: string): string {
	return withoutControls(text).replace(/\r\n?/g, "\n").replace(UNSEEN, "");
}

/**
 * `text` in one case. A letter whose length would change stays as it is, as that would move every place after it. By way
 * of the capital, so that the two small sigmas, for example, are one.
 */
function folded(text: string): string {
	return text
		.replace(/[A-Z]+/g, (letters) => letters.toLowerCase())
		.replace(/[^\p{ASCII}]/gu, (letter) => {
			const upper = letter.toUpperCase();
			const lower = upper.toLowerCase();
			return upper.length === letter.length && lower.length === letter.length ? lower : letter;
		});
}

/** `text` in one case without white space. */
function pack(text: string): Packed {
	const from = new Uint32Array(text.length);
	const to = new Uint32Array(text.length);
	let count = 0;
	const packed = folded(text).replace(/\S+/g, (word, start: number) => {
		for (let each = 0; each < word.length; each++) {
			from[count] = start + each;
			to[count++] = start + each + 1;
		}
		return word;
	});
	return { text: packed.replace(/\s+/g, ""), from, to };
}

/** The forms `value` is printed in, besides those that are read back (`WRITINGS`). */
function formsOf(value: string): readonly string[] {
	const parts = writingsOf(value);
	const encoded = new Set<string>();
	// Also with the line break `echo` puts at its end.
	for (const text of [value, ...parts, ...parts.map((part) => `${part}\n`)]) {
		const bytes = Buffer.from(text, "utf8");
		encoded.add(bytes.toString("hex"));
		for (const each of base64Of(bytes)) encoded.add(each);
	}
	return [...new Set([...parts, ...encoded])];
}

/**
 * What is secret of `value`, unencoded. A letter with an accent is one character or two, and some programs and file
 * systems change one into the other.
 */
function writingsOf(value: string): readonly string[] {
	return [...new Set(partsOf(value).flatMap((part) => [part, part.normalize("NFC"), part.normalize("NFD")]))];
}

/** What is secret of `value`: all of it, but for a key file without its first and last lines. */
function partsOf(value: string): readonly string[] {
	const parts: string[][] = [[]];
	for (const line of value.split("\n"))
		if (FRAME.test(line.trim())) parts.push([]);
		else parts.at(-1)!.push(line);
	return parts.map((lines) => lines.join("\n").trim()).filter((part) => part !== "");
}

/**
 * `bytes` in base64 wherever they stand in a longer text: three alignments, each without the first characters, which
 * depend on what stands before. The last depends on what follows, so it only counts at the text's end.
 */
function base64Of(bytes: Buffer): readonly string[] {
	return [0, 1, 2].flatMap((shift) => {
		const text = Buffer.concat([Buffer.alloc(shift), bytes])
			.toString("base64")
			.replaceAll("=", "")
			.slice(Math.ceil((shift * 8) / 6));
		// A short form is looked for whole, so without its last character too.
		return [text, text.slice(0, -1)].flatMap((each) => [each, each.replaceAll("+", "-").replaceAll("/", "_")]);
	});
}
