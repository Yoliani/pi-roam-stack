// Which model looks when nobody chose one, and what a picture costs.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { withoutSecrets } from "../ask.ts";
import { chooseLooker, perPicture, takesPictures } from "../choose.ts";

const rows = (provider: string, models: Record<string, readonly [input: number, output: number]>) =>
	({
		provider,
		name: provider,
		providerName: provider,
		models: Object.entries(models).map(([model, [input, output]]) => ({
			model,
			name: model,
			cost: { input, output, cacheRead: 0, cacheWrite: 0 },
		})),
	}) as unknown as ProviderRows;
const chosen = (...all: ProviderRows[]) => chooseLooker(all, null)?.model;

it("automatic takes the dearest within a cent, then the cheapest, then one without a price", () => {
	assert.equal(chosen(rows("a", { small: [0.1, 0.5], good: [2, 10], top: [10, 50] })), "good");
	assert.equal(chosen(rows("a", { top: [10, 50], high: [5, 25] })), "high");
	assert.equal(chosen(rows("a", { plan: [0, 0] })), "plan");
	assert.equal(chosen(rows("a", { plan: [0, 0], small: [0.1, 0.5] })), "small");
	assert.equal(chosen(), undefined);
});

it("equal prices: the nearest provider, then the highest version", () => {
	const versions = { "eye-5-6": [2, 10], "eye-5-10": [2, 10], "eye-5": [2, 10] } as const;
	assert.equal(chosen(rows("a", versions)), "eye-5-10");
	assert.equal(chooseLooker([rows("far", versions), rows("near", versions)], null)?.provider, "near");
});

it("a tier whose requests may be dropped is chosen only when there is nothing else", () => {
	assert.equal(chosen(rows("a", { "k-spot": [2, 10], small: [0.1, 0.5] })), "small");
	assert.equal(chosen(rows("a", { "k-us-flex": [2, 10] })), "k-us-flex");
	assert.equal(chosen(rows("a", { "spotlight-1": [2, 10], small: [0.1, 0.5] })), "spotlight-1");
});

it("a chosen model is taken or there is none: never another", () => {
	const all = [rows("a", { small: [0.1, 0.5] })];
	assert.equal(chooseLooker(all, { provider: "a", model: "small" } as never)?.model, "small");
	assert.equal(chooseLooker(all, { provider: "a", model: "gone" } as never), null);
});

it("a price of zero is an unknown price", () => {
	assert.equal(perPicture({ cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }), null);
	assert.equal(perPicture({ cost: { input: 2, output: 10, cacheRead: 0, cacheWrite: 0 } }), 0.0082);
});

it("a definition that doesn't say it takes pictures doesn't", () => {
	assert.equal(takesPictures({ input: ["text", "image"] }), true);
	for (const other of [{ input: ["text"] }, {}, null, undefined]) assert.equal(takesPictures(other), false);
});

it("an error never shows a key", () => {
	assert.equal(withoutSecrets("bad abcd1234 in abcd1234", ["Bearer abcd1234"]), "bad [redacted] in [redacted]");
	assert.equal(withoutSecrets("bad key abc", ["abc"]), "its provider refused the request");
	assert.equal(withoutSecrets(undefined, []), "it failed without saying why");
});
