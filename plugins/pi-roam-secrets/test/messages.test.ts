// Every text is there in Spanish too, with the same names and numbers put in.
import assert from "node:assert/strict";
import { it } from "node:test";
import { messages } from "../messages.ts";

it("the texts are complete in both languages", () => {
	const [english, spanish] = ["en", "es"].map((locale) => {
		const { messages: texts } = messages.translations.find((each) => each.locale === locale)!;
		return Object.entries(texts).map(([key, text]) => [key, typeof text === "function" ? text.length : text !== ""]);
	});
	assert.ok(english!.length > 60);
	assert.deepEqual(spanish, english);
});
