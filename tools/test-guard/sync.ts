// Puts the test guard into every plugin: the memory guard and the rule against elements in comparing assertions in its
// test folder, the rule in its biome.json, and the guard before its test commands. `--check` changes nothing and fails
// where something is missing or differs. Only plugins git knows are touched.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const HERE = import.meta.dirname;
const ROOT = join(HERE, "../..");
const GUARD = "node test/memory-guard.ts ";
const RULE = "./test/no-elements.grit";

const check = process.argv.includes("--check");
const wrong: string[] = [];

function put(path: string, text: string): void {
	let now: string | undefined;
	try {
		now = readFileSync(join(ROOT, path), "utf8");
	} catch {
		// Not there yet.
	}
	if (now === text) return;
	wrong.push(path);
	if (!check) writeFileSync(join(ROOT, path), text);
}

const manifests = execFileSync("git", ["-C", ROOT, "ls-files", ":(glob)plugins/*/plugin.json"], { encoding: "utf8" });
for (const plugin of manifests.trim().split("\n").map(dirname)) {
	for (const file of ["memory-guard.ts", "no-elements.grit"])
		put(`${plugin}/test/${file}`, readFileSync(join(HERE, file), "utf8"));
	const biome = JSON.parse(readFileSync(join(ROOT, plugin, "biome.json"), "utf8"));
	if (!biome.plugins?.includes(RULE)) {
		const plugins = JSON.stringify([...(biome.plugins ?? []), RULE]);
		const settings = Object.entries({ ...biome, plugins: undefined }).filter(([, value]) => value !== undefined);
		const written = settings.map(([name, value]) => `"${name}": ${JSON.stringify(value)}`);
		put(`${plugin}/biome.json`, `{ ${[...written, `"plugins": ${plugins}`].join(", ")} }\n`);
	}
	// As text: what else is in it stays as it is written.
	const manifest = readFileSync(join(ROOT, plugin, "package.json"), "utf8");
	put(
		`${plugin}/package.json`,
		manifest.replace(/("test(?::[a-z]+)?": ")(?!node test\/memory-guard\.ts )/g, `$1${GUARD}`),
	);
}
if (wrong.length > 0) {
	console.log(`${check ? "The test guard is missing or differs in" : "Written"}:\n${wrong.join("\n")}`);
	if (check) console.log("Run node tools/test-guard/sync.ts and commit what it writes.");
	process.exitCode = check ? 1 : 0;
}
