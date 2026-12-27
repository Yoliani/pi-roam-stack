// Writes plugins/connections/packs/files.ts: every pack's files as text, since a plugin's server can't import a SKILL.md.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = fileURLToPath(new URL("../plugins/connections/packs/", import.meta.url));
const folders = readdirSync(at, { withFileTypes: true })
	.filter((one) => one.isDirectory())
	.map(({ name }) => name)
	.sort();
const packs = folders.map((folder) =>
	readdirSync(at + folder, { recursive: true, withFileTypes: true })
		.filter((one) => one.isFile() && !one.name.startsWith("."))
		.map((one) => `${one.parentPath}/${one.name}`.slice(at.length + folder.length + 1))
		.sort()
		.map(
			(path) =>
				`\t\t${JSON.stringify(path)}:\n\t\t\t${JSON.stringify(readFileSync(`${at}${folder}/${path}`, "utf8"))},\n`,
		)
		.join(""),
);
writeFileSync(
	`${at}files.ts`,
	`// Written by scripts/packs.mjs from the folders beside it: don't edit.\nimport type { PackFiles } from "../server/packs.ts";\n\nexport const PACKS: readonly PackFiles[] = [\n${packs.map((files) => `\t{\n${files}\t},\n`).join("")}];\n`,
);
// The other files are formatted by hand first: `npx biome check --write`.
execFileSync(fileURLToPath(new URL("../node_modules/.bin/biome", import.meta.url)), [
	"format",
	"--write",
	`${at}files.ts`,
]);
