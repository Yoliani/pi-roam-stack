// The texts: Spanish has every one English has, of the same kind.
import assert from "node:assert/strict";
import { it } from "node:test";
import { messages } from "../messages.ts";

it("has every text in both languages", () => {
	const catalogs = messages.translations as readonly { locale: string; messages: Record<string, unknown> }[];
	const [en, es] = ["en", "es"].map((locale) => catalogs.find((each) => each.locale === locale)?.messages);
	assert.deepEqual(Object.keys(es!).sort(), Object.keys(en!).sort());
	for (const [key, text] of Object.entries(en!)) assert.equal(typeof es![key], typeof text, key);
});
