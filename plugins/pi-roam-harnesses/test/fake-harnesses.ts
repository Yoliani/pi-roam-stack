// What the page tests' server starts with: every harness's command is the scripted agent of `fake-acp.mjs`, so no
// installed harness and no account is reached. And a copy of the built-in plugins outside this folder: a plugin's build
// refuses the contracts it imports (`/v1/environments`) from a Pi Roam in the plugin's own `node_modules`.
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { commandVariable, HARNESS_IDS } from "../harnesses.ts";

/** Pi Roam's own plugins. */
const BUILT_INS = fileURLToPath(
	new URL("../plugins", import.meta.resolve("@earendil-works/pi-roam/tsconfig.plugin.json")),
);

export async function server() {
	const fake = fileURLToPath(new URL("fake-acp.mjs", import.meta.url));
	const folder = await mkdtemp(join(tmpdir(), "harnesses-page-"));
	const builtIn = join(folder, "plugins");
	await cp(BUILT_INS, builtIn, { recursive: true });
	return {
		options: { builtIn },
		env: Object.fromEntries(HARNESS_IDS.map((id) => [commandVariable(id), fake])),
		reset: () => {},
		close: () => rm(folder, { recursive: true, force: true }),
	};
}
