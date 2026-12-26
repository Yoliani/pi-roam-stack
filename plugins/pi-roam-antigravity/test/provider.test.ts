// Antigravity as a model provider against the scripted `agy acp`: Pi's tools run in the middle of its turn, its own
// are refused, and each request sends only what its session hasn't seen.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type AssistantMessage,
	cleanupSessionResources,
	type Message,
	normalizeContext,
	type SimpleStreamOptions,
} from "@earendil-works/pi-roam/v1/worker";
import { modelOf, offeredModels } from "../agy/model.ts";
import { streamAntigravity } from "../agy/provider.ts";

const model = modelOf({ id: "neon", name: "Neon", contextWindow: 1_000_000, levels: ["low", "high"] });
const tools = [
	{ name: "bash", description: "Runs a command", parameters: { type: "object", properties: {} } as never },
];

let folder: string;
beforeEach(() => {
	folder = mkdtempSync(join(tmpdir(), "antigravity-provider-test-"));
	process.env.PI_ANTIGRAVITY_COMMAND = fileURLToPath(new URL("fake-agy.mjs", import.meta.url));
	process.env.FAKE_AGY_LOG = join(folder, "log");
});
afterEach(() => {
	cleanupSessionResources("c1");
	for (const name of ["PI_ANTIGRAVITY_COMMAND", "FAKE_AGY_LOG", "FAKE_AGY_SIGNED_OUT"]) delete process.env[name];
	rmSync(folder, { recursive: true, force: true });
});

const user = (content: string): Message => ({ role: "user", content, timestamp: 0 });
const result = (toolCallId: string, text: string): Message => ({
	role: "toolResult",
	toolCallId,
	toolName: "bash",
	content: [{ type: "text", text }],
	isError: false,
	timestamp: 0,
});
const ask = (messages: Message[], options: SimpleStreamOptions = {}): Promise<AssistantMessage> =>
	streamAntigravity(model, normalizeContext({ systemPrompt: "Be Pi.", messages, tools }), {
		sessionId: "c1",
		...options,
	}).result();
const textOf = ({ content }: AssistantMessage) =>
	content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
const callsOf = ({ content }: AssistantMessage) =>
	content.flatMap((block) => (block.type === "toolCall" ? [block] : []));
/** What the fake `agy` was sent. */
const sent = (method: string) =>
	readFileSync(join(folder, "log"), "utf8")
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line))
		.filter((message) => message.method === method);

it("runs Pi's tools in the middle of one turn, both calls at once, and takes a message sent meanwhile", async () => {
	const first = await ask([user("two tools")]);
	assert.equal(first.stopReason, "toolUse");
	assert.equal(textOf(first), "Looking.");
	const calls = callsOf(first);
	assert.deepEqual(calls.map((call) => call.arguments).toSorted(), [{ command: "ls" }, { command: "pwd" }]);
	assert.equal(first.usage.totalTokens, 110);

	const results = calls.map((call, index) => result(call.id, `out${index}`));
	const second = await ask([user("two tools"), first, ...results, user("hurry")]);
	assert.equal(second.stopReason, "stop", second.errorMessage);
	assert.match(textOf(second), /out0/);
	assert.match(textOf(second), /out1/);
	assert.match(textOf(second), /hurry/);
	assert.equal(second.usage.totalTokens, 125);
	assert.equal(sent("session/prompt").length, 1);
});

it("sends only what is new, and tells the conversation again when Pi changed it", async () => {
	const first = await ask([user("echo one")]);
	const second = await ask([user("echo one"), first, user("echo two")]);
	assert.equal(textOf(second), '["echo two"]');
	// Compacted: the first answer is gone.
	const third = await ask([user("Summary: we said one and two."), user("echo three")]);
	assert.match(textOf(third), /Summary/);
	const elsewhere = { ...first, responseId: "other", provider: "x", model: "y" } as AssistantMessage;
	const fourth = await ask([user("echo a"), elsewhere, user("echo b")]);
	assert.match(textOf(fourth), /<conversation>.*echo a.*Assistant.*echo b/s);
});

it("refuses Antigravity's own tools and sends it on", async () => {
	const answer = await ask([user("own tool")]);
	assert.equal(textOf(answer), "nudged");
	assert.equal(answer.stopReason, "stop");
});

it("stops at once, and the next request starts afresh", async () => {
	const stop = new AbortController();
	const hanging = ask([user("hang")], { signal: stop.signal });
	setTimeout(() => stop.abort(), 300);
	assert.equal((await hanging).stopReason, "aborted");
	assert.match(textOf(await ask([user("hang"), user("echo again")])), /echo again/);
	assert.equal(sent("session/new").length, 2);
});

it("goes on in a new session when the one with the open calls is gone", async () => {
	const first = await ask([user("two tools")]);
	cleanupSessionResources("c1");
	const calls = callsOf(first);
	const answer = await ask([user("two tools"), first, ...calls.map(({ id }) => result(id, "late")), user("echo on")]);
	assert.match(textOf(answer), /Result of bash.*late.*echo on/s);
});

it("answers with an error when its session can't even be made", { timeout: 10_000 }, async () => {
	const before = process.env.TMPDIR;
	process.env.TMPDIR = join(folder, "gone");
	try {
		const answer = await ask([user("echo hi")]);
		assert.equal(answer.stopReason, "error");
		assert.match(answer.errorMessage ?? "", /ENOENT/);
	} finally {
		if (before === undefined) delete process.env.TMPDIR;
		else process.env.TMPDIR = before;
	}
});

it("gives Pi's instructions to the session, and says when nobody is signed in", async () => {
	await ask([user("echo hi")]);
	assert.match(sent("session/new")[0].params._meta.antigravity.systemPrompt.append, /Be Pi\./);
	cleanupSessionResources("c1");
	process.env.FAKE_AGY_SIGNED_OUT = "1";
	const answer = await ask([user("echo hi")]);
	assert.equal(answer.stopReason, "error");
	assert.match(answer.errorMessage ?? "", /agy login/);
});

it("lists the models agy offers, each with its window, and no thinking when it has none", async () => {
	const offered = await offeredModels();
	assert.deepEqual(offered, [
		{ id: "neon", name: "Neon", contextWindow: 1_000_000, levels: [] },
		{ id: "carbon", name: "Carbon", contextWindow: 500_000, levels: [] },
	]);
	assert.equal(modelOf(offered[0]!).reasoning, false);
});
