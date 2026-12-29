// Makes a password in the page, from the browser's random numbers for keys (`crypto.getRandomValues`).

export const LENGTH_MIN = 12;
export const LENGTH_MAX = 64;
export const LENGTH_START = 20;

const LETTERS = ["ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz"];
const DIGITS = "0123456789";
/** Those that most sites take, and that need no quotes in most places. */
const SYMBOLS = "!#%*+-.:=?@_";

/**
 * A password of `length` characters with at least one of each sort. Drawn whole again until it has them, so every such
 * password is equally likely.
 */
export function generated({ length, symbols }: { readonly length: number; readonly symbols: boolean }): string {
	const sorts = [...LETTERS, DIGITS, ...(symbols ? [SYMBOLS] : [])];
	const all = sorts.join("");
	for (;;) {
		const password = Array.from({ length }, () => all[below(all.length)]).join("");
		if (sorts.every((sort) => [...sort].some((each) => password.includes(each)))) return password;
	}
}

/** A whole number from 0 to `end` - 1, each equally likely: a byte past the last whole multiple is drawn again. */
function below(end: number): number {
	const limit = 256 - (256 % end);
	const byte = new Uint8Array(1);
	do crypto.getRandomValues(byte);
	while (byte[0]! >= limit);
	return byte[0]! % end;
}
