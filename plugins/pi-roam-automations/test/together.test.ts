// This plugin and this repository's Pull requests, each as it is, with a stand-in `gh`: that the two still understand each
// other. Skipped where Pull requests doesn't stand beside this folder, since each works alone.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chmod, cp, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { method, obj, plugin } from "@earendil-works/pi-roam/v1";
import { clock, MINUTE, testPi, wake } from "./pi.ts";

const PULLS = fileURLToPath(new URL("../../pi-roam-pull-requests", import.meta.url));
/** Its loop, by its name: one turn now. */
const Watcher = plugin("edgardo.pulls").local("watcher", {
	version: 1,
	params: {},
	members: { round: method(obj({})) },
});
const WHEN = { kind: "github", host: "github.com", owner: "acme", repo: "shop", event: "checks", branch: "" } as const;

it("runs once for a check that fails after it was set", { skip: !existsSync(PULLS) }, async () => {
	const base = await mkdtemp(join(tmpdir(), "automations-together-"));
	const failed = async (...names: string[]) => {
		const nodes = names.map((name) => ({
			__typename: "CheckRun",
			id: name,
			name,
			status: "COMPLETED",
			conclusion: "FAILURE",
			completedAt: new Date().toISOString(),
		}));
		const target = { oid: "a1", statusCheckRollup: { contexts: { nodes } } };
		const repository = { defaultBranchRef: { name: "main", target, associatedPullRequests: { nodes: [] } } };
		await writeFile(join(base, "new"), JSON.stringify({ data: { viewer: { login: "ana" }, repository } }));
		await rename(join(base, "new"), join(base, "answer"));
	};
	await writeFile(join(base, "gh"), `#!/bin/sh\ncat > /dev/null\ncat "${base}/answer"\n`);
	await chmod(join(base, "gh"), 0o755);
	await failed("old");
	const { PATH } = process.env;
	process.env.PATH = [base, PATH].join(delimiter);
	const copy = join(base, "pulls");
	await cp(PULLS, copy, { recursive: true, filter: (from) => !/\/(node_modules|test)$/.test(from) });
	const pi = await testPi("now", undefined, [copy]);
	try {
		const session = await pi.makeSession("Desk", { model: await pi.model("Desk", ["Looked."]) });
		const id = await pi.make({ target: wake(session), when: WHEN });
		const round = () => pi.asServer(async (ctx) => void (await (await ctx.get(Watcher, {})).round({}, ctx)));
		await round();
		assert.deepEqual(await pi.runs(id), []);
		clock.forward(6 * MINUTE);
		await failed("old", "test");
		await round();
		const run = await pi.ended(id);
		assert.deepEqual(
			[run.cause, run.events[0]!.names, run.events[0]!.url],
			["github", ["test"], "https://github.com/acme/shop/commit/a1"],
		);
		clock.forward(20 * MINUTE);
		await round();
		await pi.look();
		assert.equal((await pi.runs(id)).length, 1);
		assert.deepEqual(pi.server().errors, []);
	} finally {
		await pi.close();
		process.env.PATH = PATH;
		await rm(base, { recursive: true, force: true });
	}
});
