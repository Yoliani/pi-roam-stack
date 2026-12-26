// What a program printed: its end, kept as text. Bytes become text as one stream, so a character cut between two pieces
// stays whole.

import { stripVTControlCharacters } from "node:util";

/** The most of a running command's output that is kept, and of an ended one's, in characters. */
export const KEPT_RUNNING = 1_000_000;
export const KEPT_ENDED = 200_000;

/** The most text one read answers. */
export const READ_CHARACTERS = 50_000;

export class Output {
	#decoder = new TextDecoder();
	#text = "";
	/** Where the next byte belongs in all that was printed. */
	#next = 0;
	#isCut = false;

	/** The text of `bytes` printed from `offset` on; what came before (a machine that repeats) is left out. */
	decode(bytes: Uint8Array, offset: number): string {
		if (offset + bytes.length <= this.#next) return "";
		if (offset > this.#next) {
			// The machine no longer has what was between.
			this.#isCut = true;
			this.#decoder = new TextDecoder();
		}
		const fresh = bytes.subarray(Math.max(0, this.#next - offset));
		this.#next = offset + bytes.length;
		return this.#decoder.decode(fresh, { stream: true });
	}

	add(text: string): void {
		this.#text += text;
		// Cut now and then, not at every piece.
		if (this.#text.length > KEPT_RUNNING * 1.5) this.#cutTo(KEPT_RUNNING);
	}

	/** Says that something before is not here. */
	cutBefore(): void {
		this.#isCut = true;
	}

	#cutTo(most: number): void {
		if (this.#text.length <= most) return;
		this.#text = tail(this.#text, most);
		this.#isCut = true;
	}

	get next(): number {
		return this.#next;
	}

	/** What is kept at the end. */
	last(): { readonly text: string; readonly isCut: boolean } {
		this.#cutTo(KEPT_ENDED);
		return { text: this.#text, isCut: this.#isCut };
	}

	get text(): string {
		return this.#text;
	}

	get isCut(): boolean {
		return this.#isCut;
	}
}

/** The last `most` characters of `text`, never from the middle of one. */
export function tail(text: string, most: number): string {
	if (text.length <= most) return text;
	const from = text.length - most;
	const code = text.charCodeAt(from);
	return text.slice(code >= 0xdc00 && code <= 0xdfff ? from + 1 : from);
}

/** `text` as a terminal would leave it: no colours or other codes, and of each line what was written over it last. */
export function plain(text: string): string {
	return (
		stripVTControlCharacters(text)
			.replace(/\r+\n/g, "\n")
			.split("\n")
			.map((line) => (line.includes("\r") ? (line.split("\r").findLast((part) => part !== "") ?? "") : line))
			.join("\n")
			// biome-ignore lint/suspicious/noControlCharactersInRegex: these are what is taken out.
			.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "")
	);
}

/** The last `lines` lines of `text` in at most `characters`, and whether something before them is left out. */
export function lastLines(
	text: string,
	lines: number,
	characters: number,
): { readonly text: string; readonly isCut: boolean } {
	// A piece is enough: more than that is never answered.
	const near = tail(text, characters * 4);
	const whole = plain(near).replace(/\n+$/, "");
	const shown = tail(whole.split("\n").slice(-lines).join("\n"), characters);
	return { text: shown, isCut: near.length < text.length || shown.length < whole.length };
}
