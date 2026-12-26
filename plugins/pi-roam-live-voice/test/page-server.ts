// What the page tests' server starts with: a copy of Pi's own plugins outside this folder. A build refuses a contract of
// theirs (`/v1/harness`) that lies in the tested plugin's own `node_modules`, as it does here.
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const BUILT_INS = fileURLToPath(new URL("../node_modules/@earendil-works/pi-roam/plugins", import.meta.url));

export async function server() {
	const folder = await mkdtemp(join(tmpdir(), "voice-page-"));
	const builtIn = join(folder, "plugins");
	await cp(BUILT_INS, builtIn, { recursive: true });
	return {
		options: { builtIn },
		reset: () => {},
		close: () => rm(folder, { recursive: true, force: true }),
	};
}
