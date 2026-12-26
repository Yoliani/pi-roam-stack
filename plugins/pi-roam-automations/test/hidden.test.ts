// What a text can hide is shown by its code, and what only looks odd isn't.
import assert from "node:assert/strict";
import { it } from "node:test";
import { hidesIn, plainly } from "../hidden.ts";

it("writes out what can't be seen or turns the text around", () => {
	assert.equal(plainly("a\u202Eb\u2066c\u200Bd\u00ADe\uFEFF"), "a[U+202E]b[U+2066]c[U+200B]d[U+00AD]e[U+FEFF]");
	// Letters of the tags block spell words nobody sees.
	assert.equal(plainly("ok\u{E0068}\u{E0069}"), "ok[U+E0068][U+E0069]");
	assert.equal(plainly("a\rb\u0000\u2028\u3164\u{E0101}"), "a[U+000D]b[U+0000][U+2028][U+3164][U+E0101]");
	assert.equal(hidesIn("a\u200Db"), 1);
	assert.equal(hidesIn("a\uFE0Fb\uFE01"), 2);
});

it("leaves plain text, emoji and accents alone", () => {
	for (const text of ["Hola, ¿qué tal?\n\tSí", "👩‍💻 👨‍👩‍👧 👍🏽 ❤️", "日本語 العربية עברית", ""])
		assert.equal(plainly(text), text);
});
