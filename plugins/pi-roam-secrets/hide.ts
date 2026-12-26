// Hides the keys a command was given in what it printed (`docs/threat-model.md`, "Hiding values in output"). A value is
// looked for in the forms programs print it in. From each form every run of 12 characters counts, so one line or a cut
// piece of a longer key is found too. Spaces, line breaks and letter case are ignored, which finds a value that was
// wrapped, spaced or changed in case. Shorter values are looked for whole, as they stand.

import { stripVTControlCharacters } from "node:util";
import { VALUE_MIN } from "./rules.ts";

export type Hidden = { readonly name: string; readonly value: string };

/** How many characters in a row of a value are enough to hide them. */
export const RUN = 12;

/** The shortest encoded form of a short value looked for: a shorter one is part of ordinary words. */
const ENCODED_MIN = 6;

/** A key file's first and last line: the same in every key, so no secret. */
const FRAME = /^-----(BEGIN|END) [A-Z0-9 ]+-----$/;

/** `text` with every key of `keys` hidden, and without the terminal's control characters. */
export function hide(text: string, keys: readonly Hidden[]): string {
	const shown = plain(text);
	/** For each character of `shown`, the key it belongs to: its index in `keys` and one more, 0 for none. */
	const owner = new Uint8Array(shown.length);
	const mark = (from: number, to: number, key: number) => {
		for (let at = from; at < to; at++) if (owner[at] === 0) owner[at] = key + 1;
	};
	/** Each key's runs, by its index. */
	const runs = keys.map(() => new Set<string>());
	const whole: { readonly form: string; readonly key: number }[] = [];
	for (const [key, { value }] of keys.entries())
		for (const form of formsOf(value)) {
			const packed = pack(form).text;
			if (packed.length < RUN) whole.push({ form: lower(form.trim()), key });
			else for (let at = 0; at + RUN <= packed.length; at++) runs[key]!.add(packed.slice(at, at + RUN));
		}
	const { text: packed, at: origin } = pack(shown);
	let last = -1;
	for (let at = 0; at + RUN <= packed.length; at++) {
		const run = packed.slice(at, at + RUN);
		// Two keys may share a run: it belongs to the one it goes on from.
		last = runs[last]?.has(run) === true ? last : runs.findIndex((each) => each.has(run));
		if (last !== -1) mark(origin[at]!, origin[at + RUN - 1]! + 1, last);
	}
	const lowered = lower(shown);
	for (const { form, key } of whole)
		for (let at = lowered.indexOf(form); at !== -1; at = lowered.indexOf(form, at + 1))
			mark(at, at + form.length, key);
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

/** `text` as a chat shows it: no colours or cursor moves, and no invisible characters that would part a value. */
function plain(text: string): string {
	return (
		stripVTControlCharacters(text)
			.replaceAll("\r\n", "\n")
			.replaceAll("\r", "\n")
			// biome-ignore lint/suspicious/noControlCharactersInRegex: these are what is taken out
			.replace(/[\u0000-\u0008\u000b-\u001f\u007f\u00ad\u200b-\u200f\u2060-\u2064\ufeff]/g, "")
	);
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
	const parts = partsOf(value);
	const encoded = new Set<string>();
	for (const part of parts) {
		const json = JSON.stringify(part).slice(1, -1);
		const ascii = json.replace(
			/[^\u0020-\u007e]/g,
			(char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
		);
		for (const each of [json, ascii]) {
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
		encoded.add(html.replaceAll('"', "&#34;").replaceAll("'", "&#x27;"));
	}
	// Also with the line break `echo` puts at its end.
	for (const text of [value, ...parts, ...parts.map((part) => `${part}\n`)]) {
		const bytes = Buffer.from(text, "utf8");
		encoded.add(bytes.toString("hex"));
		for (const each of base64Of(bytes)) encoded.add(each);
	}
	return [...new Set([...parts, ...[...encoded].filter((form) => form.length >= ENCODED_MIN)])];
}

/** What is secret of `value`: all of it, but for a key file without its first and last lines. */
function partsOf(value: string): readonly string[] {
	const parts: string[][] = [[]];
	for (const line of value.split("\n"))
		if (FRAME.test(line.trim())) parts.push([]);
		else parts.at(-1)!.push(line);
	return parts.map((lines) => lines.join("\n").trim()).filter((part) => part.length >= VALUE_MIN);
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
		// A short text is looked for whole, so without its last character too.
		return [text, text.slice(0, -1)].flatMap((each) => [each, each.replaceAll("+", "-").replaceAll("/", "_")]);
	});
}
