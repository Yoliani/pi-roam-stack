// Hides the keys a command was given in what it printed (`docs/threat-model.md`, "Hiding values in output"). A value is
// looked for in the forms programs print it in. From each form every run of 12 characters counts, so one line or a cut
// piece of a longer key is found too; a shorter form is looked for whole. Spaces, line breaks, letter case and
// characters no one sees are ignored on both sides, which finds a value that was wrapped, spaced or changed in case.

import { setImmediate as turn } from "node:timers/promises";
import { stripVTControlCharacters } from "node:util";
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
	const { text: packed, at: origin } = pack(shown);
	const mark = (from: number, length: number, key: number) => {
		const end = origin[from + length - 1]! + 1;
		for (let at = origin[from]!; at < end; at++) if (owner[at] === 0) owner[at] = key + 1;
	};
	const sought: Sought[] = [];
	for (const { value } of keys) sought.push(await soughtOf(value));
	let last = -1;
	for (let at = 0; at < packed.length; at++) {
		if (at % AT_ONCE === AT_ONCE - 1) await turn();
		if (at + RUN <= packed.length) {
			const run = packed.slice(at, at + RUN);
			// Two keys may share a run: it belongs to the one it goes on from.
			if (last === -1 || !sought[last]!.runs.has(run)) last = sought.findIndex(({ runs }) => runs.has(run));
			if (last !== -1) mark(at, RUN, last);
		}
		for (const [key, { whole }] of sought.entries())
			for (const [length, forms] of whole)
				if (at + length <= packed.length && forms.has(packed.slice(at, at + length))) mark(at, length, key);
	}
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

/** `text` as a chat shows it: no colours or cursor moves, and nothing no one sees, which would part a value. */
function plain(text: string): string {
	return stripVTControlCharacters(text).replace(/\r\n?/g, "\n").replace(UNSEEN, "");
}

/** Lower case for A to Z alone: other letters can change their length, which would move every place after them. */
function lower(text: string): string {
	return text.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
}

/** `text` in lower case without white space, and where each of its characters was. */
function pack(text: string): { readonly text: string; readonly at: Uint32Array } {
	const at = new Uint32Array(text.length);
	let count = 0;
	const packed = lower(text).replace(/\S+/g, (word, from: number) => {
		for (let each = 0; each < word.length; each++) at[count++] = from + each;
		return word;
	});
	return { text: packed.replace(/\s+/g, ""), at };
}

/** The forms `value` is printed in. */
function formsOf(value: string): readonly string[] {
	const parts = writingsOf(value);
	const encoded = new Set<string>();
	for (const part of parts) {
		const json = JSON.stringify(part).slice(1, -1);
		const ascii = json.replace(
			/[^\u0020-\u007e]/g,
			(char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
		);
		// As Go writes it.
		const go = json.replace(/[<>&]/g, (char) => `\\u00${char.charCodeAt(0).toString(16)}`);
		for (const each of [json, ascii, go]) {
			encoded.add(each);
			encoded.add(each.replaceAll("/", "\\/"));
		}
		// A half of a character pair can't be in an address.
		const url = encodeURIComponent(part.toWellFormed());
		for (const each of [url, url.replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`)]) {
			encoded.add(each);
			encoded.add(each.replaceAll("%20", "+"));
			encoded.add(each.replaceAll("%2F", "/"));
		}
		const html = part.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
		encoded.add(html);
		encoded.add(html.replaceAll('"', "&quot;").replaceAll("'", "&#39;"));
		encoded.add(html.replaceAll('"', "&quot;").replaceAll("'", "&apos;"));
		encoded.add(html.replaceAll('"', "&#34;").replaceAll("'", "&#x27;"));
	}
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
