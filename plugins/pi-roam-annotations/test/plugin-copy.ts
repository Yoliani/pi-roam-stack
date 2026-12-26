// A plugin's folder without what a Pi wouldn't load: its node_modules hold Pi's own plugins, and none may lie in
// another. What it depends on itself comes along.

import { cp, readFile } from "node:fs/promises";
import { basename, join } from "node:path";

/** Copies the plugin at `from` into `folder`; answers where it is. */
export async function pluginCopy(from: string, folder: string): Promise<string> {
	const to = join(folder, basename(from));
	await cp(from, to, { recursive: true, filter: (path) => !/\/(node_modules|test|\.git)$/.test(path) });
	const { dependencies = {} } = JSON.parse(await readFile(join(from, "package.json"), "utf8")) as {
		readonly dependencies?: Readonly<Record<string, string>>;
	};
	for (const name of Object.keys(dependencies))
		await cp(join(from, "node_modules", name), join(to, "node_modules", name), { recursive: true });
	return to;
}
