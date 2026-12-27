// The plugin as the tests' servers load it: a copy without node_modules, gone when the test's process ends.
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pluginCopy } from "./plugin-copy.ts";

const folder = realpathSync(mkdtempSync(join(tmpdir(), "connections-")));
process.on("exit", () => rmSync(folder, { recursive: true, force: true }));

export const ROOT = await pluginCopy(resolve(import.meta.dirname, ".."), folder);
