// The rule against elements in comparing assertions, run by Biome: BIOME names it, else a plugin's own is used.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, globSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { it } from "node:test";

const HERE = join(import.meta.dirname, "..");
const BIOME = process.env.BIOME ?? globSync(join(HERE, "../../plugins/*/node_modules/.bin/biome"))[0];

/** The lines of `code` the rule refuses, and all it said. */
function refused(code: readonly string[]): { lines: number[]; said: string } {
	assert.ok(BIOME !== undefined, "no Biome: install a plugin's packages, or name one in BIOME");
	const folder = mkdtempSync(join(tmpdir(), "no-elements-"));
	try {
		for (const file of ["biome.json", "no-elements.grit"]) cpSync(join(HERE, file), join(folder, file));
		writeFileSync(join(folder, "a.test.tsx"), code.join("\n"));
		const { stdout, stderr } = spawnSync(resolve(BIOME), ["lint", "--max-diagnostics=100", "."], {
			cwd: folder,
			encoding: "utf8",
		});
		const said = stdout + stderr;
		assert.doesNotMatch(said, /errored/);
		const lines = [...said.matchAll(/a\.test\.tsx:(\d+):\d+ plugin/g)].map(([, line]) => Number(line));
		return { lines, said };
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

it("refuses an element on either side of a comparing assertion, and says what to write", () => {
	const risky = [
		'assert.equal(page.screen.queryByText("x"), null);',
		'await waitFor(() => assert.equal(page.screen.queryByRole("dialog"), null, "gone"));',
		'assert.strictEqual(null, document.querySelector("a"));',
		'assert.deepEqual(document.querySelector<HTMLElement>("a")!, null);',
		'assert.deepStrictEqual(await page.screen.findByRole("a"), null);',
		'assert.notEqual(document.querySelector("a") as HTMLElement, null);',
		"assert.notStrictEqual(document.activeElement, other);",
		"assert.notDeepEqual(document.body, other);",
		"assert.notDeepStrictEqual(panel()?.parentElement, null);",
		'assert.equal(first?.closest("b"), null);',
		'assert.deepEqual(document.querySelectorAll("a"), []);',
		'assert.deepEqual(within(x).getAllByRole("a"), []);',
		'assert.equal(document.getElementById("a"), null);',
		'assert.equal(first?.querySelector<HTMLElement>("b"), null);',
		'assert.equal(\n\tdocument.querySelector("a"),\n\tnull,\n);',
	];
	const { lines, said } = refused(risky);
	assert.deepEqual(
		lines,
		risky.map((_, index) => index + 1),
	);
	assert.match(said, /Write assert\.ok\(element === null\), or compare its text or a count: assert\.equal\(element\?\.textContent, text\)\./);
});

it("raises no false alarm on a text, a count, an attribute or an element that is only used", () => {
	const fine = [
		'assert.equal(document.querySelector("a")?.textContent, "x");',
		'assert.equal((await page.screen.findByRole("a")).textContent, "x");',
		'assert.equal(document.querySelectorAll("a").length, 2);',
		'assert.equal(within(x).getAllByRole("radio").length, 21);',
		'assert.equal(document.activeElement?.getAttribute("aria-label"), "x");',
		'assert.equal(first?.closest("b")?.textContent, "x");',
		'assert.equal(first?.querySelector<HTMLElement>("b")?.id, "x");',
		'assert.equal(panel()?.parentElement?.tagName, "MAIN");',
		'assert.deepEqual(rows(figure.querySelector("table")!)[1], ["a"]);',
		'assert.deepEqual([...document.querySelectorAll("a")].map((a) => a.textContent), ["x"]);',
		"assert.equal(paste(document.body, { files }), true);",
		'assert.ok(document.querySelector("a") === null);',
		"assert.ok(document.activeElement === other);",
		'assert.equal(document.querySelector("a") === null, true);',
		'expect.equal(document.querySelector("a"), null);',
	];
	assert.deepEqual(refused(fine).lines, []);
});

it("can't see an element from a variable, a helper or a list", () => {
	const unseen = [
		"assert.equal(button, null);",
		'assert.equal(field("Name"), null);',
		'assert.equal([...document.querySelectorAll("a")].at(-1), null);',
		'assert.deepEqual({ at: document.querySelector("a") }, {});',
		'equal(document.querySelector("a"), null);',
	];
	assert.deepEqual(refused(unseen).lines, []);
});
