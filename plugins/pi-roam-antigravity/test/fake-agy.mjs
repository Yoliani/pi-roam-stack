#!/usr/bin/env node
// A stand-in for `agy acp`: the messages the real one (1.6.1) sends, scripted by the prompt's text. It appends each
// request it gets to the file FAKE_AGY_LOG names.
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
const update = (value) => send({ method: "session/update", params: { sessionId: "s1", update: value } });
const say = (text) => update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text } });
const model = { value: "neon" };
const configOptions = () => [
	{
		id: "model",
		name: "Model",
		category: "model",
		type: "select",
		currentValue: model.value,
		options: [
			{ value: "neon", name: "Neon" },
			{ value: "carbon", name: "Carbon" },
		],
	},
];
let turn;
let server;
let nextAsk = 0;
const asked = new Map();
/** Calls Pi's tool as Antigravity does: asks leave first, then calls it over MCP; answers its result's text. */
async function pi(name, args) {
	const id = `p${++nextAsk}`;
	const allowed = new Promise((resolve) => asked.set(id, resolve));
	const options = [
		{ optionId: "allow", name: "Allow", kind: "allow_once" },
		{ optionId: "deny", name: "Deny", kind: "reject_once" },
	];
	const toolCall = { toolCallId: id, name, title: `Run ${name}`, kind: "other", rawInput: args };
	send({ id, method: "session/request_permission", params: { sessionId: "s1", toolCall, options } });
	if ((await allowed) !== "allow") return undefined;
	const response = await fetch(server.url, {
		method: "POST",
		headers: Object.fromEntries(server.headers.map((one) => [one.name, one.value])),
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method: "tools/call",
			params: { name: name.replace("mcp_pi_", ""), arguments: args },
		}),
	});
	return (await response.json()).result.content.map(({ text }) => text).join("|");
}
const spent = (inputTokens, outputTokens, cachedReadTokens) =>
	update({
		sessionUpdate: "usage_update",
		used: 0,
		size: 1000,
		_meta: { antigravity: { turnUsage: { inputTokens, outputTokens, cachedReadTokens, thoughtTokens: 0 } } },
	});
const end = (stopReason) => {
	send({ id: turn, result: { stopReason } });
	turn = undefined;
};

createInterface({ input: process.stdin }).on("line", (line) => {
	const message = JSON.parse(line);
	if (process.env.FAKE_AGY_LOG) appendFileSync(process.env.FAKE_AGY_LOG, `${line}\n`);
	const { id, method, params } = message;
	if (method === undefined) {
		const { outcome, optionId } = message.result.outcome;
		if (asked.has(id)) return asked.get(id)(optionId);
		if (turn === undefined) return;
		say(outcome === "cancelled" ? "cancelled" : optionId);
		return end(outcome === "cancelled" ? "cancelled" : "end_turn");
	}
	switch (method) {
		case "initialize":
			return send({ id, result: { protocolVersion: 1 } });
		case "session/new":
			server = params.mcpServers[0];
			if (process.env.FAKE_AGY_SIGNED_OUT)
				return send({ id, error: { code: -32000, message: "Authentication required" } });
			return send({ id, result: { sessionId: "s1", configOptions: configOptions() } });
		case "session/resume":
			server = params.mcpServers[0];
			if (process.env.FAKE_AGY_LOST) return send({ id, error: { code: -32002, message: "not found" } });
			return send({ id, result: { configOptions: configOptions() } });
		case "session/set_config_option":
			model.value = params.value;
			update({ sessionUpdate: "usage_update", used: 0, size: params.value === "carbon" ? 500_000 : 1_000_000 });
			return send({ id, result: { configOptions: configOptions() } });
		case "session/cancel":
			if (turn !== undefined) end("cancelled");
			return;
		case "session/prompt": {
			turn = id;
			const text = params.prompt.at(-1).text;
			if (text === "two tools") {
				spent(100, 10, 0);
				say("Looking.");
				void Promise.all([pi("mcp_pi_bash", { command: "ls" }), pi("mcp_pi_bash", { command: "pwd" })]).then(
					(got) => {
						spent(120, 15, 100);
						say(got.join("+"));
						end("end_turn");
					},
				);
				return;
			}
			if (text === "own tool") {
				void pi("write_file", { Path: "/x" }).then(() => end("end_turn"));
				return;
			}
			if (text.startsWith("echo")) {
				say(JSON.stringify(params.prompt.map((one) => one.text)));
				return end("end_turn");
			}
			if (text.startsWith("That tool of yours is refused")) {
				say("nudged");
				return end("end_turn");
			}
			if (text === "crash") return process.exit(3);
			if (text === "hang") return say("on it");
			// A question that leaves out what its call said before.
			if (text === "ask edit") {
				const diff = { type: "diff", path: "/work/a.ts", oldText: "one\ntwo", newText: "one\n2" };
				const toolCall = { toolCallId: "e1", title: "Edit files", kind: "edit", status: "pending" };
				update({ sessionUpdate: "tool_call", ...toolCall, content: [diff] });
				return send({
					id: "q1",
					method: "session/request_permission",
					params: {
						sessionId: "s1",
						toolCall: { ...toolCall, locations: [{ path: "/work/a.ts" }] },
						options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }],
					},
				});
			}
			if (text === "hang in a tool") {
				say("on it");
				const call = { toolCallId: "h1", title: "Sleep", kind: "execute", status: "in_progress" };
				return update({ sessionUpdate: "tool_call", ...call });
			}
			if (text.startsWith("ask")) {
				const rawInput = { CommandLine: text === "ask long" ? "x".repeat(70_000) : "rm -rf build" };
				const toolCall = { toolCallId: "c1", title: "Run command", kind: "execute", status: "pending", rawInput };
				update({ sessionUpdate: "tool_call", ...toolCall });
				return send({
					id: "q1",
					method: "session/request_permission",
					params: {
						sessionId: "s1",
						toolCall,
						options: [
							{ optionId: "allow", name: "Allow", kind: "allow_once" },
							{ optionId: "deny", name: "Deny", kind: "reject_once" },
						],
					},
				});
			}
			update({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "hm" } });
			say("Hel");
			say("lo");
			return end("end_turn");
		}
	}
});
