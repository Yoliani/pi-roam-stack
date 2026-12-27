// The logos' files are drawings by others: they hold shapes only, and say where they are from.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { it } from "node:test";

const FOLDER = new URL("../plugins/connections/web/logos/", import.meta.url);
const read = (file: string) => readFileSync(new URL(file, FOLDER), "utf8");

it("holds nothing that runs or loads something", () => {
	const files = readdirSync(FOLDER).filter((file) => file !== "SOURCES.md");
	assert.ok(files.length > 100);
	for (const file of files) {
		assert.match(file, /^[\w-]+\.svg$/);
		const svg = read(file);
		assert.doesNotMatch(svg, /<(script|style|foreignObject|image|animate|set|a|filter)\b|<[!?]|\son\w+\s*=/i, file);
		assert.doesNotMatch(svg, /href\s*=\s*["'](?!#)|url\(\s*["']?(?!#)|javascript:|data:/i, file);
	}
});

it("names a free license for each", () => {
	const rows = read("SOURCES.md").match(/^\| \S+\.\S+ \|.*$/gm) ?? [];
	assert.ok(rows.length > 100);
	for (const row of rows) assert.match(row, /\| (CC0-1\.0|MIT) \|/);
});
