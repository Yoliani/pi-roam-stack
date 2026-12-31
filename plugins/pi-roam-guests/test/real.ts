// The real plugins beside this one, for what depends on their names: copied, never imported from their folders. A copy
// takes Pi Roam from this plugin's node_modules, whatever the original has: with another one, its contracts would be
// strangers to this test's Pi ("not a declared contract").

import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { cp, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

export const PLUGINS = resolve(import.meta.dirname, "../..");
const HERE = resolve(import.meta.dirname, "..");

let base: string | undefined;
const copies = new Map<string, Promise<string>>();

/** Where a copy of the plugin in `folder` is. */
export function copyOf(folder: string): Promise<string> {
	let copy = copies.get(folder);
	if (copy === undefined) {
		if (base === undefined) {
			const made = mkdtempSync(join(tmpdir(), "guests-real-"));
			base = made;
			process.once("exit", () => rmSync(made, { recursive: true, force: true }));
		}
		copy = make(folder, join(base, `${copies.size}-${basename(folder)}`));
		copies.set(folder, copy);
	}
	return copy;
}

async function make(from: string, to: string): Promise<string> {
	await cp(from, to, { recursive: true, filter: (path) => !/\/(node_modules|\.git)$/.test(path) });
	if (!existsSync(join(to, "node_modules"))) await symlink(join(HERE, "node_modules"), join(to, "node_modules"));
	return to;
}

/** What file `file` of the plugin in `folder` exports. */
export const exportsOf = async (folder: string, file: string): Promise<Record<string, unknown>> =>
	import(join(await copyOf(folder), file));
