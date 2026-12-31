// What the look promises and no page test can ask: the page's tests run without a person's wish for less motion, and a
// page can't read its own style sheets.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";

const css = await readFile(join(import.meta.dirname, "../ui/guests.module.css"), "utf8");

it("moves the dots only for who hasn't asked for less motion", () => {
	const asked = "@media (prefers-reduced-motion: no-preference) {";
	const [before, inside] = css.split(asked) as [string, string];
	assert.equal(css.split(asked).length, 2);
	const end = inside.indexOf("\n}");
	assert.match(inside.slice(0, end), /animation: typing/);
	assert.doesNotMatch(`${before}${inside.slice(end)}`, /\banimation(-name)?:/);
});

it("rests on two of Pi's own marks and no more, as the README says", async () => {
	const marks = new Set(css.replace(/\/\*[\s\S]*?\*\//g, "").match(/\[data-transcript[\w-]*/g));
	assert.deepEqual([...marks].sort(), ["[data-transcript-drawn", "[data-transcript-user"]);
	const readme = await readFile(join(import.meta.dirname, "../README.md"), "utf8");
	for (const mark of marks) assert.ok(readme.includes(`\`${mark.slice(1)}\``), mark);
});
