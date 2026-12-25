// Numbers as people read them.
import assert from "node:assert/strict";
import { it } from "node:test";
import { amount, tick } from "../messages.ts";

it("a value has its unit, and as many decimals as its chart needs", () => {
	assert.equal(amount(1240, "ms", 1000), "1,240 ms");
	assert.equal(amount(12.4, "%", 30), "12.4%");
	assert.equal(amount(48.33333, "", 380), "48.33");
	assert.equal(amount(1.0025, "", 0.01), "1.0025", "close values stay apart");
	assert.equal(amount(0.00031, "s", 500), "0.00031 s", "small is not zero");
	assert.equal(amount(0, "s", 500), "0 s");
});

it("an axis writes large values short, unless that would make two the same", () => {
	assert.equal(tick(2_500_000, 500_000, 3_000_000), "2.5M");
	assert.equal(tick(1500, 250, 1500), "1,500");
	assert.equal(tick(1_000_200, 100, 1_000_400), "1,000,200");
	assert.equal(tick(0.9975, 0.0025, 1.0025), "0.9975");
	assert.equal(tick(2.5, 2.5, 10), "2.5");
});
