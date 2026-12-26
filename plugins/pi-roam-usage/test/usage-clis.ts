// What the page tests' server starts with: the stand-in CLIs of `fake-clis.ts` first on its PATH, so no account is read.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fakeClis } from "./fake-clis.ts";

export async function server() {
	const folder = await mkdtemp(join(tmpdir(), "usage-page-"));
	return {
		env: { PATH: [await fakeClis(folder), process.env.PATH].join(delimiter), FAKE_USAGE: "ok" },
		reset: () => {},
		close: () => rm(folder, { recursive: true, force: true }),
	};
}
