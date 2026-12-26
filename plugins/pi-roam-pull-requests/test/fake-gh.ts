// What the page tests' server starts with: a stand-in `gh` first on its PATH, so no account is read. It answers of
// acme/shop what the file at `FAKE_GH` says, which `pulls.node.ts` writes.
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Pi Roam's own plugins, which the server gets as a copy outside this folder: a plugin's build refuses the contracts it
 * imports (`/v1/harness`) from a Pi Roam in the plugin's own `node_modules`.
 */
const BUILT_INS = fileURLToPath(
	new URL("../plugins", import.meta.resolve("@earendil-works/pi-roam/tsconfig.plugin.json")),
);

let copied: string | undefined;

/** The copy, made once for all of the run's servers. */
function builtIns(): string {
	if (copied !== undefined) return copied;
	const folder = mkdtempSync(join(tmpdir(), "pulls-built-ins-"));
	process.once("exit", () => rmSync(folder, { recursive: true, force: true }));
	copied = join(folder, "plugins");
	cpSync(BUILT_INS, copied, { recursive: true });
	return copied;
}

const SCRIPT = `
const pulls = JSON.parse(require("node:fs").readFileSync(process.env.FAKE_GH, "utf8"));
const say = (value) => console.log(JSON.stringify(value));
let input = "";
process.stdin.on("data", (text) => { input += text; }).on("end", () => {
	const files = /pulls\\/(\\d+)\\/files/.exec(process.argv.at(-1));
	if (files) return say(pulls[files[1]].files);
	const { query } = JSON.parse(input);
	const asked = (text) => ({ pullRequest: pulls[/pullRequest\\(number: (\\d+)/.exec(text)[1]] ?? null });
	if (query.includes("reviewThreads")) return say({ data: { repository: asked(query) } });
	const lookups = query.split(/(?=p\\d+: repository)/).slice(1);
	say({ data: Object.fromEntries(lookups.map((each) => [each.split(":")[0], asked(each)])) });
});
`;

export async function server() {
	const folder = await mkdtemp(join(tmpdir(), "pulls-page-"));
	const script = join(folder, "gh.cjs");
	const answers = join(folder, "answers.json");
	await writeFile(script, SCRIPT);
	await writeFile(answers, "{}");
	await writeFile(join(folder, "gh"), `#!/bin/sh\nexec "${process.execPath}" "${script}" "$@"\n`);
	await chmod(join(folder, "gh"), 0o755);
	return {
		options: { builtIn: builtIns() },
		env: { PATH: [folder, process.env.PATH].join(delimiter), FAKE_GH: answers },
		// No `reset`: the plugin's server remembers what it read, so each case has a server of its own.
		close: () => rm(folder, { recursive: true, force: true }),
	};
}
