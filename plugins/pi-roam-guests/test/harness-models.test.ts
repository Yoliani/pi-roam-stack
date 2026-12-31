// The harnesses by the real plugins' own contracts: a kind or an API that is wrong, or renamed there, shows here. Also
// that every model provider of this repository was looked at, so that a new one is put on one side or the other.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { HARNESSES, isHarnessApi, isHarnessKind } from "../harness-models.ts";
import { exportsOf, PLUGINS } from "./real.ts";

/** Every plugin with a model provider: the file that declares it, its names there, and whether it is a harness. */
const PROVIDERS = [
	{ file: "pi-roam-harnesses/engine/contract.ts", kind: "HarnessProvider", api: "ENGINE_API", isHarness: true },
	{ file: "pi-roam-antigravity/contract.ts", kind: "AntigravityProvider", api: "ANTIGRAVITY_API", isHarness: true },
	// `claude` without tools: Pi runs each call (`claude-code.test.ts`).
	{ file: "pi-roam-claude-code/contract.ts", kind: "ClaudeCodeProvider", api: "CLAUDE_CODE_API", isHarness: false },
] as const;

const real = async ({ file, kind, api }: (typeof PROVIDERS)[number]) => {
	const [plugin, ...rest] = file.split("/");
	const all = await exportsOf(join(PLUGINS, plugin!), rest.join("/"));
	return { kind: (all[kind] as { readonly name: string }).name, api: all[api] as string };
};

for (const provider of PROVIDERS)
	it(`takes ${provider.file.split("/")[0]}'s models for ${provider.isHarness ? "a harness's" : "Pi's own"}`, async () => {
		const { kind, api } = await real(provider);
		assert.ok(kind.endsWith(".provider") && api !== "", "read from the plugin");
		assert.equal(isHarnessKind(kind), provider.isHarness, `the server, by kind ${kind}`);
		assert.equal(isHarnessApi(api), provider.isHarness, `the worker, by API ${api}`);
		// One pair: the server and the worker mean the same provider.
		assert.equal(
			HARNESSES.filter((each) => each.kind === kind && each.api === api).length,
			provider.isHarness ? 1 : 0,
		);
	});

it("names nothing but those", async () => {
	const harnesses = await Promise.all(PROVIDERS.filter(({ isHarness }) => isHarness).map(real));
	const byKind = (all: readonly { readonly kind: string }[]) => all.map(({ kind }) => kind).sort();
	assert.deepEqual(byKind(HARNESSES), byKind(harnesses));
});

it("has looked at every model provider of this repository", async () => {
	const found: string[] = [];
	for (const plugin of await readdir(PLUGINS)) {
		const files = await readdir(join(PLUGINS, plugin), { recursive: true }).catch(() => []);
		for (const file of files) {
			if (!file.endsWith(".ts") || /(^|\/)(node_modules|test)\//.test(file)) continue;
			if (/implements: ModelProvider\b/.test(await readFile(join(PLUGINS, plugin, file), "utf8")))
				found.push(`${plugin}/${file}`);
		}
	}
	assert.deepEqual(found.sort(), PROVIDERS.map(({ file }) => file as string).sort());
});
