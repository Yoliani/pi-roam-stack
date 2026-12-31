// What the page tests' server starts with: the stand-in for the Captains plugin, the test model provider, which offers
// nothing until a case makes one, and the
// built-in plugins from a copy. A plugin's build refuses their contracts where Pi Roam lies in its own node_modules.
import { constants, cp, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";

const BUILT_INS = fileURLToPath(new URL("../node_modules/@earendil-works/pi-roam/plugins", import.meta.url));

export async function server() {
	const folder = await realpath(await mkdtemp(join(tmpdir(), "guests-page-")));
	const builtIn = join(folder, "plugins");
	await cp(BUILT_INS, builtIn, { recursive: true, mode: constants.COPYFILE_FICLONE });
	const captains = join(folder, "captains");
	await cp(fileURLToPath(new URL("fakes/captains", import.meta.url)), captains, { recursive: true });
	return {
		options: { builtIn, plugins: [TEST_MODEL_PROVIDER, captains] },
		reset: () => {},
		close: () => rm(folder, { recursive: true, force: true }),
	};
}
