// The tool as an agent gets and calls it.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { SHOW_TOOL } from "../plugin.ts";
import { pluginCopy } from "./plugin-copy.ts";
import { BARS, UNUSABLE } from "./samples.ts";

let folder: string;
let server: TestServer;
let harness: TestHarness;
beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "visuals-"));
	const plugin = await pluginCopy(resolve(import.meta.dirname, ".."), folder);
	server = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	harness = await testHarness(server, { plugins: [plugin] }, context);
});
afterEach(async () => {
	await harness?.close(context);
	await server?.close(context);
	await rm(folder, { recursive: true, force: true });
});

it("the agent draws, and data that can't be drawn is no failure", async () => {
	harness.respond([
		fauxAssistantMessage([fauxToolCall(SHOW_TOOL, BARS), fauxToolCall(SHOW_TOOL, UNUSABLE)], {
			stopReason: "toolUse",
		}),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await harness.ask("How long does the build take?", context)).status, "done");
	assert.deepEqual(
		harness.results().map(({ text }) => text),
		[
			"Drawn.",
			`Not drawn, shown as a plain table: value 2 of series 1 "Time", "35 to 40", is no number that can be drawn. You may correct this and call once more; if this was that call, don't draw it again.`,
		],
	);
});
