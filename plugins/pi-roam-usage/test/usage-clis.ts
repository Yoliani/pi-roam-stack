// What the page tests' server starts with: the stand-in CLIs of `fake-clis.ts` first on its PATH, so no account is read, and
// the built-in plugins from a copy: a plugin's build refuses their contracts where Pi Roam lies in its own node_modules.
import { constants, cp, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fakeClis } from "./fake-clis.ts";

const BUILT_INS = fileURLToPath(new URL("../node_modules/@earendil-works/pi-roam/plugins", import.meta.url));

export async function server() {
	const folder = await realpath(await mkdtemp(join(tmpdir(), "usage-page-")));
	const builtIn = join(folder, "plugins");
	await cp(BUILT_INS, builtIn, { recursive: true, mode: constants.COPYFILE_FICLONE });
	return {
		options: { builtIn },
		env: { PATH: [await fakeClis(folder), process.env.PATH].join(delimiter), FAKE_USAGE: "ok" },
		reset: () => {},
		close: () => rm(folder, { recursive: true, force: true }),
	};
}
