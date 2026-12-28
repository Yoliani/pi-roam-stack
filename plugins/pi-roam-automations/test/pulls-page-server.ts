// The page tests' server with the stand-in for Pull requests, which answers what a case says (`github.node.ts`).
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { server as plain } from "./page-server.ts";

export async function server() {
	const { close, options, ...rest } = await plain();
	const folder = await mkdtemp(join(tmpdir(), "automations-pulls-"));
	const pulls = join(folder, "pulls");
	await cp(fileURLToPath(new URL("fakes/pulls", import.meta.url)), pulls, { recursive: true });
	Object.assign(globalThis, { automationsTestGitHub: { asked: 0, now: { happened: [], trouble: null } } });
	return {
		...rest,
		options: { ...options, plugins: [...options.plugins, pulls] },
		close: async () => {
			await close();
			await rm(folder, { recursive: true, force: true });
		},
	};
}
