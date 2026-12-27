// A Pi without any other model: the harnesses offer nothing there, so a new session asks for a sign-in instead of starting
// on one of them by itself.
import assert from "node:assert/strict";
import { cp, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { owner, TEST_MODEL_PROVIDER, testModelProvider, testServer } from "@earendil-works/pi-roam/v1/testing";

it("offers no harness until this Pi had another model, and then goes on offering them", async () => {
	const own = await realpath(await mkdtemp(join(tmpdir(), "harness-alone-")));
	const plugin = join(own, "pi-roam-harnesses");
	const skip = new Set(["node_modules", "test"]);
	const root = fileURLToPath(new URL("../", import.meta.url));
	await cp(root, plugin, { recursive: true, filter: (from) => !skip.has(basename(from)) });
	const builtIn = join(own, "plugins");
	const pis = new URL("../plugins", import.meta.resolve("@earendil-works/pi-roam/tsconfig.plugin.json"));
	await cp(fileURLToPath(pis), builtIn, { recursive: true });
	const t = await testServer({ builtIn, plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	try {
		const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const names = () =>
			t.host.root(async (ctx) => {
				const models = await ctx.get(SessionModels, { workspace: pi, agents: "new" });
				await until(models.complete, (isComplete) => isComplete, ctx);
				return (await models.list!({}, ctx)).flatMap((row) => row.models.map(({ name }) => name));
			}, context);
		// Longer than it takes to look for another provider twice.
		await new Promise((resolve) => setTimeout(resolve, 2_500));
		assert.deepEqual(await names(), []);
		await testModelProvider(t, { workspace: pi, by: await owner(t, context) }, context);
		while (!(await names()).includes("Codex, its own agent")) await new Promise((resolve) => setTimeout(resolve, 50));
	} finally {
		await t.close(context);
		await rm(own, { recursive: true, force: true });
	}
});
