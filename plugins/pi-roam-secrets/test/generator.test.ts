// A generated password has what was asked for, and no character is likelier than another.
import assert from "node:assert/strict";
import { it } from "node:test";
import { generated, LENGTH_MAX, LENGTH_MIN } from "../generator.ts";
import { hiddenAs, nameFrom, wrongLoginName } from "../rules.ts";

it("has its length and every sort, and can be hidden in an output", () => {
	for (const length of [LENGTH_MIN, 20, LENGTH_MAX])
		for (const symbols of [true, false]) {
			const all = new Set(Array.from({ length: 200 }, () => generated({ length, symbols })));
			assert.equal(all.size, 200);
			for (const each of all) {
				assert.equal(each.length, length);
				for (const sort of [/[A-Z]/, /[a-z]/, /[0-9]/]) assert.match(each, sort);
				assert.equal(/[^A-Za-z0-9]/.test(each), symbols);
				assert.equal(hiddenAs(each), "ok");
			}
		}
});

it("uses its characters evenly", () => {
	const count = new Map<string, number>();
	const drawn = 4000 * LENGTH_MAX;
	for (let at = 0; at < 4000; at++)
		for (const each of generated({ length: LENGTH_MAX, symbols: false })) count.set(each, (count.get(each) ?? 0) + 1);
	assert.equal(count.size, 62);
	// About 4,100 each, give or take 65: a remainder taken without care would favour some by a quarter.
	for (const [each, times] of count) assert.ok(Math.abs(times / (drawn / 62) - 1) < 0.12, `${each}: ${times}`);
});

it("a title gives a name for commands, or none", () => {
	const names = ["Shop admin", "Café – Zürich 2", "  9 lives!", "日本", "path"].map(nameFrom);
	assert.deepEqual(names, ["SHOP_ADMIN", "CAFE_ZURICH_2", "LIVES", "", "PATH"]);
	assert.deepEqual(["SHOP_ADMIN", "PATH", "LC_X", "a b"].map(wrongLoginName), [undefined, "taken", "taken", "form"]);
});
