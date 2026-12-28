// What the page tests' server starts with: the test model provider, a stand-in for the Machines sidebar's marks and the
// built-in plugins from a copy. A plugin's
// build refuses their contracts where Pi Roam lies in its own node_modules.
import { constants, cp, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";

const BUILT_INS = fileURLToPath(new URL("../node_modules/@earendil-works/pi-roam/plugins", import.meta.url));

export async function server() {
	const folder = await realpath(await mkdtemp(join(tmpdir(), "tidy-page-")));
	const builtIn = join(folder, "plugins");
	await cp(BUILT_INS, builtIn, { recursive: true, mode: constants.COPYFILE_FICLONE });
	const machines = join(folder, "machines");
	await cp(join(import.meta.dirname, "fakes/machines"), machines, { recursive: true });
	return {
		options: { builtIn, plugins: [TEST_MODEL_PROVIDER, machines] },
		reset: () => {},
		close: () => rm(folder, { recursive: true, force: true }),
	};
}
