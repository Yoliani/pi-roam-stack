// The tool as an agent gets and calls it, and what it leaves in the panel.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import {
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { COMPOSE_TOOL, GenuiToolsKind, SessionPanel } from "../contract.ts";
import { readComposed } from "../spec.ts";
import { DESCRIPTION, wordsFor } from "../worker.ts";
import { pluginCopy } from "./plugin-copy.ts";
import { BOOKING, BROKEN, CHARTS, DASHBOARD } from "./samples.ts";

let folder: string;
let server: TestServer;
let harness: TestHarness;
beforeEach(async () => {
	folder = await mkdtemp(join(tmpdir(), "genui-"));
	const plugin = await pluginCopy(resolve(import.meta.dirname, ".."), folder);
	server = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	harness = await testHarness(server, { plugins: [plugin] }, context);
});
afterEach(async () => {
	await harness?.close(context);
	await server?.close(context);
	await rm(folder, { recursive: true, force: true });
});
async function composed(...calls: object[]) {
	harness.respond([
		fauxAssistantMessage(
			calls.map((args) => fauxToolCall(COMPOSE_TOOL, args as never)),
			{ stopReason: "toolUse" },
		),
		fauxAssistantMessage([fauxText("Done.")]),
	]);
	assert.equal((await harness.ask("Show me", context)).status, "done");
	return harness.results().map(({ text }) => text);
}

it("tells the agent what the person got", async () => {
	const [charts, booking, broken, nothing] = await composed(CHARTS, BOOKING, BROKEN, { items: [] });
	assert.equal(charts, "Shown.");
	assert.equal(booking, "Shown. It waits for the person: end your turn now.");
	assert.match(
		broken!,
		/^Shown\. Not as asked: item 1 \(map\).*item 3 \(form\): "API key" left out.*end your turn now\.$/,
	);
	assert.match(nothing!, /Nothing to show/);
});

/** The panel's title as a page beside the chat gets it, once it is `title`. */
const panelShows = (title: string | null) =>
	harness.host.root(async (ctx) => {
		const panel = await ctx.get(SessionPanel, { session: harness.session });
		const shown = withTicks(panel, "read")!.shown;
		const now = await until(
			shown,
			(value) => (value === null ? null : readComposed(value.args).title) === title,
			ctx,
		);
		return now?.at;
	}, context);

it("the panel keeps the last content, through a restart, until it is emptied", async () => {
	await panelShows(null);
	assert.deepEqual(await composed(DASHBOARD), ["Shown in the panel."]);
	const at = await panelShows("Release 2.4");
	await harness.restart(context);
	assert.equal(await panelShows("Release 2.4"), at);
	assert.equal(
		(await composed({ panel: true, title: "Next", items: [{ type: "text", text: "x" }] })).at(-1),
		"Shown in the panel.",
	);
	await panelShows("Next");
	assert.equal((await composed({ panel: true, items: [] })).at(-1), "Panel emptied.");
	await panelShows(null);
});

it("a place's switch takes the tool from its agents", async () => {
	const things = await thingsStore(server.host, context);
	const switches = await things.make(
		{
			kind: GenuiToolsKind.name,
			workspace: harness.workspace,
			name: "Only text",
			input: { disabled: ["compose"] },
			by: { kind: "system", as: "owner" },
		},
		context,
	);
	await harness.held(switches, () => true, context);
	harness.respond([
		fauxAssistantMessage([fauxToolCall(COMPOSE_TOOL, CHARTS as never)], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("Then in text.")]),
	]);
	await harness.ask("Show me", context);
	const last = harness.results().at(-1)!;
	assert.equal(last.isError, true, last.text);
	assert.doesNotMatch(last.text, /Shown/);
});

it("its guide stays short: it goes with every request", () => {
	assert.ok(DESCRIPTION.length < 3000, `${DESCRIPTION.length} characters`);
	for (const type of [
		"text",
		"stats",
		"table",
		"chart",
		"progress",
		"steps",
		"notice",
		"diagram",
		"columns",
		"tabs",
		"fold",
		"choices",
		"form",
		"actions",
		"quiz",
	])
		assert.match(DESCRIPTION, new RegExp(`^${type} \\{`, "m"));
	assert.equal(wordsFor(readComposed(CHARTS)), "Shown.");
});
