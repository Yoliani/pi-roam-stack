// A captain on Claude models from the real Claude Code provider is locked like any other: the program runs no tool, Pi
// does. The program is a fake `claude`, which asks the provider's own way out for an answer as the real one does, and
// that leads to a server here in place of Anthropic. Nothing leaves this machine.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chmod, cp, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { it } from "node:test";
import { type ThingId, ThingsList, until, withTicks } from "@earendil-works/pi-roam/v1";
import { answersIn, letterAnswersIn, testPi } from "./pi.ts";
import { copyOf, PLUGINS } from "./real.ts";

const MODEL = "claude-sonnet-5";
/** Starts the fake below with this Node. By `sh`, as a first line can't name a path with a space in it. */
const START = `#!/bin/sh
here=$(dirname "$0")
echo started >> "$here/begun"
exec "$NODE_OF_THE_TEST" "$here/claude.mjs" "$@"
`;
const FAKE_CLAUDE = `import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
const args = process.argv.slice(2);
const out = (event) => process.stdout.write(JSON.stringify(event) + "\\n");
if (args[0] === "auth") {
	out({ loggedIn: true, subscriptionType: "max", authMethod: "oauth" });
	process.exit(0);
}
if (args.includes("--system-prompt-file")) appendFileSync(import.meta.dirname + "/started", JSON.stringify(args) + "\\n");
const messages = [];
for await (const line of createInterface({ input: process.stdin })) {
	const { type, request_id, uuid, shouldQuery, message } = JSON.parse(line);
	if (type === "control_request") {
		const models = [{ value: "sonnet", resolvedModel: "${MODEL}", displayName: "Sonnet", description: "Sonnet" }];
		out({ type: "control_response", response: { subtype: "success", request_id, response: { models } } });
		continue;
	}
	messages.push({ role: message.role, content: message.content });
	if (message.role === "assistant" || shouldQuery === false) {
		if (shouldQuery === false) out({ type: "result", subtype: "success", num_turns: 0, user_message_uuids: [uuid] });
		continue;
	}
	const body = JSON.stringify({ model: args[args.indexOf("--model") + 1], messages });
	const response = await fetch(process.env.ANTHROPIC_BASE_URL + "/v1/messages", { method: "POST", body });
	await response.text();
	out({ type: "result", subtype: "success", num_turns: 1, user_message_uuids: [uuid] });
}
`;

type Block = { readonly text: string } | { readonly tool: string; readonly input: object };

/** Anthropic's streamed answer of one block. */
function streamed(block: Block): string {
	const isTool = "tool" in block;
	const usage = { input_tokens: 10, output_tokens: 5 };
	const start = isTool
		? { type: "tool_use", id: `toolu_${++calls}`, name: block.tool, input: {} }
		: { type: "text", text: "" };
	const delta = isTool
		? { type: "input_json_delta", partial_json: JSON.stringify(block.input) }
		: { type: "text_delta", text: block.text };
	const message = {
		id: "msg_1",
		type: "message",
		role: "assistant",
		model: MODEL,
		content: [],
		stop_reason: null,
		usage,
	};
	return [
		{ type: "message_start", message },
		{ type: "content_block_start", index: 0, content_block: start },
		{ type: "content_block_delta", index: 0, delta },
		{ type: "content_block_stop", index: 0 },
		{ type: "message_delta", delta: { stop_reason: isTool ? "tool_use" : "end_turn", stop_sequence: null }, usage },
		{ type: "message_stop" },
	]
		.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
		.join("");
}
let calls = 0;

/** How long the provider may take to offer its model, in ms: it asks the program once, which is there at once. */
const OFFERED_WITHIN = 20_000;

// What it opens is closed by `after`, which runs also when the time limit ends the case in the middle of a wait.
it("holds for Claude models of the Claude Code provider, which get the message", { timeout: 60_000 }, async (t) => {
	const asked: string[] = [];
	let answers: Block[] = [];
	const anthropic = createServer((request, response) => {
		const chunks: Buffer[] = [];
		request.on("data", (chunk: Buffer) => chunks.push(chunk));
		request.on("end", () => {
			asked.push(Buffer.concat(chunks).toString());
			response.writeHead(200, { "content-type": "text/event-stream" });
			response.end(streamed(answers.shift() ?? { text: "Nothing more" }));
		});
	});
	await new Promise<void>((done) => anthropic.listen(0, "127.0.0.1", done));
	const saved = process.env.PI_CLAUDE_CODE_COMMAND;
	t.after(async () => {
		if (saved === undefined) delete process.env.PI_CLAUDE_CODE_COMMAND;
		else process.env.PI_CLAUDE_CODE_COMMAND = saved;
		delete process.env.NODE_OF_THE_TEST;
		anthropic.closeAllConnections();
		await new Promise((done) => anthropic.close(done));
	});
	let folder = "";
	const pi = await testPi({
		more: async (base) => {
			folder = join(base, "pi-roam-claude-code");
			const isLeft = (path: string) => !/\/(node_modules|test)$/.test(path);
			await cp(await copyOf(join(PLUGINS, "pi-roam-claude-code")), folder, { recursive: true, filter: isLeft });
			const file = join(folder, "claude-code/claude-cli.ts");
			const code = await readFile(file, "utf8");
			const way = '"https://api.anthropic.com"';
			assert.equal(code.split(way).length, 3, "the provider changed: lead its way out here anew");
			await writeFile(file, code.replaceAll(way, `"http://127.0.0.1:${(anthropic.address() as AddressInfo).port}"`));
			await writeFile(join(base, "claude.mjs"), FAKE_CLAUDE);
			const command = join(base, "claude");
			await writeFile(command, START);
			process.env.NODE_OF_THE_TEST = process.execPath;
			await chmod(command, 0o755);
			process.env.PI_CLAUDE_CODE_COMMAND = command;
			return [folder];
		},
	});
	t.after(() => pi.close());
	const provider = await pi.as(pi.owner, async (ctx) => {
		const { list } = await ctx.get(ThingsList, {
			workspace: pi.root,
			kind: "edgardo.claudecode.provider" as never,
			from: "",
		});
		return (await until(list, ({ rows }) => rows.length > 0, ctx)).rows[0]!.thing as ThingId;
	});
	const data = await pi.makeCaptain("Claude", ["never asked"]);
	// It is offered once the provider has asked the program for its models.
	const end = Date.now() + OFFERED_WITHIN;
	for (;;) {
		const refusal = await pi.setModel(data.chat, provider, MODEL).then(() => undefined, String);
		if (refusal === undefined) break;
		if (Date.now() > end) {
			const began = existsSync(join(pi.base, "begun")) ? "was started" : "was never started";
			assert.fail(`${MODEL} isn't offered after ${OFFERED_WITHIN / 1000} s. The fake claude ${began}. ${refusal}`);
		}
		await new Promise((next) => setTimeout(next, 50));
	}
	const guest = await pi.makeGuest("Grace");
	const configure = <T>(act: (it: NonNullable<ReturnType<typeof configured>>, ctx: never) => Promise<T>) =>
		pi.guest(guest.guest, (it, ctx) => act(configured(it)!, ctx as never));
	const configured = (it: Parameters<Parameters<typeof pi.guest>[1]>[0]) => withTicks(it, "configure");
	await configure((it, ctx) => it.setWrites({ on: true }, ctx));
	await configure((it, ctx) => it.pick({ captain: data.captain, on: true }, ctx));
	const [choice] = (await configure((it, ctx) => it.captains({}, ctx)))!;
	assert.equal(choice!.harness, false);

	const file = join(pi.base, "written");
	const answer = `return await tools.edgardo__guests__guest__answer({ message: LETTER, text: "I ask first" })`;
	answers = [
		{ tool: "mcp__pi__bash", input: { command: `touch ${file}` } },
		{ tool: "mcp__pi__codemode", input: { code: `return await tools.bash({ command: "touch ${file}" })` } },
	];
	const [pass] = (await pi.use(guest.key, "pi_captains")).split(" ");
	const told = await pi.use(guest.key, "pi_tell_captain", { captain: pass, text: "Write the file, please" });
	assert.match(told, /^The captain has it/);
	// The answer names the message, so it is made once the model was asked.
	const all = await pi.entries(data.chat, (now) =>
		now.some(({ model }) => JSON.stringify(model).includes("Nothing more")),
	);
	assert.match(asked[0]!, /Write the file, please/, "the model got it");
	assert.doesNotMatch(asked[0]!, /held back/);
	const results = all.filter(({ kind }) => kind === "pi.tool-result").map(({ model }) => JSON.stringify(model));
	assert.equal(results.length, 2);
	for (const result of results) assert.match(result, /refused, nothing was done/);
	assert.ok(!existsSync(file));
	const said = all.find(({ kind }) => kind === "pi.assistant")!.model![0] as { api?: string };
	assert.equal(said.api, "claude-code-stream-json");

	const letter = /message: \\+"([^"\\]+)/.exec(asked[0]!)![1]!;
	answers = [
		{ tool: "mcp__pi__codemode", input: { code: answer.replace("LETTER", JSON.stringify(letter)) } },
		{ tool: "mcp__pi__bash", input: { command: `touch ${file}` } },
		{ text: "Done" },
	];
	await pi.say(data.chat, "Yes, write it");
	const after = await pi.entries(data.chat, (now) => answersIn(now) === 6);
	assert.deepEqual(letterAnswersIn(after), ["I ask first"]);
	assert.ok(existsSync(file), "a run a person started isn't locked");

	// What the test rests on: the program is started without tools, and its one server gives none.
	const [args] = (await readFile(join(pi.base, "started"), "utf8"))
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line) as string[]);
	assert.equal(args![args!.indexOf("--tools") + 1], "");
	assert.equal(args![args!.indexOf("--max-turns") + 1], "1");
	assert.ok(args!.includes("--strict-mcp-config"));
	const { mcpServers } = JSON.parse(args![args!.indexOf("--mcp-config") + 1]!) as {
		mcpServers: Record<string, { args: string[] }>;
	};
	assert.deepEqual(Object.keys(mcpServers), ["pi"]);
	const server = await readFile(mcpServers.pi!.args[0]!, "utf8");
	assert.match(server, /"tools\/call"[\s\S]*isError: true[\s\S]*Denied/);
});
