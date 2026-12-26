// What a goal's numbers say, and the prompt they stand in.
import assert from "node:assert/strict";
import { it } from "node:test";
import { epochOf } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { Goal, GoalTerms } from "../contract.ts";
import { isReached, isSpent, shareOf, wrongIn } from "../goals.ts";
import { priceOf } from "../price.ts";
import { sumOf } from "../spending.ts";
import { captainText } from "../texts.ts";

const TERMS: GoalTerms = { title: "Fast", metric: null, parts: null, proof: "npm test", crew: 4, budget: null };
const goal = (terms: Partial<GoalTerms>, more: Partial<Goal> = {}): Goal => ({
	...{ goal: 1, revision: 1, status: "active", value: null, done: 0, met: false, spent: 0, unpriced: false },
	...{ proposedAt: epochOf(1), terms: { ...TERMS, ...terms } },
	...more,
});
const down = { unit: "ms", baseline: 900, target: 300, direction: "down" } as const;
const up = { unit: "%", baseline: -10, target: 10, direction: "up" } as const;

it("says how far a goal is, whichever way its number goes", () => {
	assert.equal(shareOf(goal({ metric: down })), 0);
	assert.equal(shareOf(goal({ metric: down }, { value: 600 })), 0.5);
	assert.equal(shareOf(goal({ metric: down }, { value: 1_200 })), 0, "worse than the baseline");
	assert.equal(shareOf(goal({ metric: up }, { value: 0 })), 0.5);
	assert.equal(shareOf(goal({ parts: 4 }, { done: 1 })), 0.25);
	assert.equal(shareOf(goal({})), undefined);
});

it("knows a goal that is reached, and a budget that is spent", () => {
	assert.equal(isReached(goal({ metric: down }, { value: 300 })), true);
	assert.equal(isReached(goal({ metric: down }, { value: 301 })), false);
	assert.equal(isReached(goal({ metric: down, parts: 2 }, { done: 2 })), false, "its number decides");
	assert.equal(isReached(goal({ parts: 2 }, { done: 2 })), true);
	assert.equal(isReached(goal({})), false);
	assert.equal(isReached(goal({}, { met: true })), true);
	assert.equal(isSpent(goal({ budget: 1 }, { spent: 0.99 })), false);
	assert.equal(isSpent(goal({ budget: 1 }, { spent: 1 })), true);
	assert.equal(isSpent(goal({}, { spent: 1_000 })), false);
	assert.equal(wrongIn({ ...TERMS, metric: { ...up, direction: "down" } })?.includes("below"), true);
	assert.equal(wrongIn({ ...TERMS, metric: up }), undefined);
});

it("adds up a session's ledger, its paid tools too, and says when a model had no price", () => {
	const usage = (total: number, output = 5) => ({
		...{ input: 0, output, cacheRead: 0, cacheWrite: 0, totalTokens: output },
		cost: { input: 0, output: total, cacheRead: 0, cacheWrite: 0, total },
	});
	assert.deepEqual(sumOf({ models: { "a/b": usage(1.5) }, tools: { search: usage(0.5) } }), {
		dollars: 2,
		unpriced: false,
	});
	assert.equal(sumOf({ models: { "a/b": usage(1), "local/c": usage(0) }, tools: {} }).unpriced, true);
	assert.equal(sumOf({ models: { "a/b": usage(0, 0) }, tools: {} }).unpriced, false, "nothing asked of it yet");
});

it("keeps the captain's prompt short, and its goal in it only while one is open", () => {
	const document = (name: string) => ids.thing(name, DocumentKind);
	const files = { rules: document("d1"), crewRules: document("d2"), plan: document("d3") };
	const plain = captainText(files, 4);
	assert.ok(plain.length < 7_500, `${plain.length} characters`);
	assert.equal(captainText(files, 4, [goal({}, { status: "ended" })]), plain);
	assert.match(captainText(files, 4, [goal({}, { status: "paused" })]), /PAUSED by a person/);
	const text = captainText(files, 4, [goal({ parts: 4, budget: 2 }, { status: "active", done: 0, spent: 1.23 })]);
	assert.match(text, /0 of 4 parts done/);
	assert.doesNotMatch(text, /1\.23/, "what changes with every step would undo the prompt's cache");
});

it("knows whether the crew's default model has a price, and says when it can't", () => {
	const provider = ids.thing("p1", ModelProvider);
	const model = (id: string, output: number) => ({
		...{ model: ids.model(id), name: id.toUpperCase(), reasoning: false, contextWindow: 1 },
		thinkingLevels: ["off" as const],
		cost: { input: 0, output, cacheRead: 0, cacheWrite: 0 },
	});
	const rows = [{ provider, name: "P", providerName: "P", models: [model("free", 0), model("paid", 5)] }];
	const choice = (id: string) => ({ provider, model: ids.model(id), thinking: "off" as const });
	assert.deepEqual(priceOf(choice("free"), rows), { kind: "none", model: "FREE" });
	assert.deepEqual(priceOf(choice("paid"), rows), { kind: "priced" });
	assert.deepEqual(priceOf(choice("gone"), rows), { kind: "unknown" });
	assert.deepEqual(priceOf({ ...choice("paid"), provider: ids.thing("p2", ModelProvider) }, rows), {
		kind: "unknown",
	});
	assert.deepEqual(priceOf(null, rows), { kind: "none", model: "FREE" }, "the one a new session takes then");
	assert.deepEqual(priceOf(null, []), { kind: "unknown" });
});

it("tells the captain what its budget doesn't stop, and that a pause does stop starts", () => {
	const document = (name: string) => ids.thing(name, DocumentKind);
	const files = { rules: document("d1"), crewRules: document("d2"), plan: document("d3") };
	const text = (terms: Partial<GoalTerms>, more: Partial<Goal>) => captainText(files, 4, [goal(terms, more)]);
	assert.match(text({ budget: 5 }, {}), /models without a price don't count/);
	assert.doesNotMatch(text({ budget: 5 }, {}), /neither counts nor stops/);
	assert.match(text({ budget: 5 }, { unpriced: true }), /neither counts nor stops/);
	assert.doesNotMatch(text({}, { unpriced: true }), /neither counts nor stops/, "without a budget nothing to say");
	assert.match(text({}, { status: "paused" }), /PAUSED by a person: starts are refused/);
});
