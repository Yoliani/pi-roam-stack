// What the page tests' server starts with: the scripted models, copied out of this plugin's folder since no plugin may
// lie inside another, and the built-in plugins from a copy: a plugin's build refuses their contracts where Pi Roam lies
// in its own node_modules.
import { constants, cp, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pluginCopy } from "./plugin-copy.ts";

const HERE = import.meta.dirname;
const BUILT_INS = resolve(HERE, "../node_modules/@earendil-works/pi-roam/plugins");

export async function server() {
	const folder = await realpath(await mkdtemp(join(tmpdir(), "council-page-")));
	const builtIn = join(folder, "plugins");
	await cp(BUILT_INS, builtIn, { recursive: true, mode: constants.COPYFILE_FICLONE });
	return {
		options: { builtIn, plugins: [await pluginCopy(join(HERE, "models"), folder)] },
		reset: () => {},
		close: () => rm(folder, { recursive: true, force: true }),
	};
}
