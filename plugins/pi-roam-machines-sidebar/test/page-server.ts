// What the page tests' server starts with, each in a copy: Pi Roam builds no plugin that takes another's contract from
// inside the plugin's own `node_modules`, where the built-in plugins lie here, and none that lies in another plugin, as
// the test plugin `other-machine/` does.

import { constants } from "node:fs";
import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";

/** The built-in plugins the sidebar and what it opens need, with those they require: each one more slows every start. */
const NEEDED = new Set(
	(
		"things sign-in chrome control environments files harness sessions transcript mentions layout coding commands " +
		"preferences providers secrets auth radius runner tools"
	).split(" "),
);

const here = import.meta.dirname;

export async function server() {
	const folder = await mkdtemp(join(tmpdir(), "machines-page-"));
	const builtIn = join(folder, "plugins");
	const otherMachine = join(folder, "other-machine");
	await cp(join(here, "../node_modules/@earendil-works/pi-roam/plugins"), builtIn, {
		recursive: true,
		mode: constants.COPYFILE_FICLONE,
	});
	await cp(join(here, "other-machine"), otherMachine, { recursive: true });
	const folders = (await readdir(builtIn, { withFileTypes: true })).filter((entry) => entry.isDirectory());
	const leaveOut = folders.map(({ name }) => name).filter((name) => !NEEDED.has(name));
	return {
		options: { builtIn, leaveOut, plugins: [otherMachine, TEST_MODEL_PROVIDER] },
		reset: () => {},
		close: () => rm(folder, { recursive: true, force: true }),
	};
}
