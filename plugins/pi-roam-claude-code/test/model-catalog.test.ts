// The model definitions' limits: Pi's built-in Anthropic catalog when the model is known, the `[1m]` suffix, and the
// fallback for newer models Pi doesn't list yet (which report adaptive thinking).

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import * as catalog from "../claude-code/model-catalog.ts";

const { modelFromDiscovery, setBuiltinAnthropicModels } = catalog;

it("gives a discovered model its built-in context window and output-token limit, ignoring description prose", () => {
	setBuiltinAnthropicModels([
		{ id: "claude-sonnet-5", contextWindow: 1_000_000, maxTokens: 128_000 },
		{ id: "claude-haiku-4-5-20251001", contextWindow: 200_000, maxTokens: 64_000 },
	]);
	const sonnet = modelFromDiscovery({
		value: "sonnet",
		resolvedModel: "claude-sonnet-5",
		displayName: "Sonnet 5",
		description: "Most efficient for simpler tasks",
		supportsEffort: true,
		supportedEffortLevels: ["low", "high", "max"],
		supportsAdaptiveThinking: true,
	});
	assert.equal(sonnet.id, "claude-sonnet-5");
	assert.equal(sonnet.contextWindow, 1_000_000);
	assert.equal(sonnet.maxTokens, 128_000);

	const haiku = modelFromDiscovery({
		value: "haiku",
		resolvedModel: "claude-haiku-4-5-20251001",
		displayName: "Haiku 4.5",
		description: "Fastest for quick answers",
	});
	assert.equal(haiku.contextWindow, 200_000);
	assert.equal(haiku.maxTokens, 64_000);
});

it("treats a [1m] route as 1M context even when the base model is 200K", () => {
	setBuiltinAnthropicModels([{ id: "claude-opus-4-5", contextWindow: 200_000, maxTokens: 64_000 }]);
	const opus = modelFromDiscovery({
		value: "opus[1m]",
		resolvedModel: "claude-opus-4-5[1m]",
		displayName: "Opus (1M context)",
		description: "Opus 4.5",
		supportsEffort: true,
		supportsAdaptiveThinking: true,
	});
	assert.equal(opus.id, "claude-opus-4-5");
	assert.equal(opus.contextWindow, 1_000_000);
});

it("falls back on the model's own facts for a model Pi's catalog doesn't list yet", () => {
	setBuiltinAnthropicModels([]);
	const mythos = modelFromDiscovery({
		value: "claude-mythos-5-2",
		resolvedModel: "claude-mythos-5-2",
		displayName: "Mythos 5.2",
		description: "",
		supportsEffort: true,
		supportsAdaptiveThinking: true,
	});
	assert.equal(mythos.contextWindow, 1_000_000);
	assert.equal(mythos.maxTokens, 128_000);

	const old = modelFromDiscovery({
		value: "claude-haiku-4-5-20251001",
		resolvedModel: "claude-haiku-4-5-20251001",
		displayName: "Haiku 4.5",
		description: "Fastest for quick answers",
	});
	assert.equal(old.contextWindow, 200_000);
	assert.equal(old.maxTokens, 64_000);
});

it("tells a session's worker what the server read: the route to ask for, and whether the model thinks adaptively", async () => {
	// The worker is another process: it has the definition as JSON and the shipped list, not the account's.
	const definition = (value: string, resolvedModel: string, supportsAdaptiveThinking: boolean) =>
		JSON.stringify(
			modelFromDiscovery({ value, resolvedModel, displayName: value, description: "", supportsAdaptiveThinking }),
		);
	const given = [
		definition("opus[1m]", "claude-opus-5-5[1m]", true),
		definition("haiku", "claude-haiku-4-5-20251001", false),
	];
	const program = `
		const { readFileSync } = await import("node:fs");
		const worker = await import(${JSON.stringify(new URL("../claude-code/model-catalog.ts", import.meta.url).href)});
		worker.claudeCodeModels();
		console.log(JSON.stringify(JSON.parse(readFileSync(0, "utf8")).map((text) => {
			const model = JSON.parse(text);
			worker.learnModel?.(model);
			return [worker.nativeModel(model.id), worker.supportsAdaptiveThinking(model.id), worker.supportsDisabledThinking(model.id)];
		})));`;
	const { stdout } = spawnSync(
		process.execPath,
		["--import", "@earendil-works/pi-roam/v1/testing/register", "--input-type=module", "-e", program],
		{
			cwd: fileURLToPath(new URL("../", import.meta.url)),
			input: JSON.stringify(given),
			encoding: "utf8",
			timeout: 20_000,
		},
	);
	assert.deepEqual(JSON.parse(stdout), [
		["opus[1m]", true, false],
		["haiku", false, true],
	]);
});
