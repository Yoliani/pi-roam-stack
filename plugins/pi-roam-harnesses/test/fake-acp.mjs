#!/usr/bin/env node
// A stand-in for a harness's ACP agent (`agy acp`, `opencode acp`, the Claude and Codex adapters): the messages they
// send, scripted by the prompt's text. It appends each request it gets to the file FAKE_ACP_LOG names.
//   FAKE_ACP_CAPS: `resume` (the default), `load` (session/load only, replaying its history) or `none`.
//   FAKE_ACP_LOST: resuming or loading fails as the adapters do ("Internal error", the reason in `data`).
//   FAKE_ACP_SIGNED_OUT: a new session needs a sign-in.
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
const caps = process.env.FAKE_ACP_CAPS ?? "resume";
const lost = (id) =>
	send({ id, error: { code: -32603, message: "Internal error", data: { message: "Session not found" } } });
let turn;
let askLater = false;
/** Asks to run `command`. */
const ask = (command) => {
	const rawInput = { command };
	const toolCall = { toolCallId: "c1", title: "Run command", kind: "execute", status: "pending", rawInput };
	update({ sessionUpdate: "tool_call", ...toolCall });
	send({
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
};
const end = (stopReason) => {
	send({ id: turn, result: { stopReason } });
	turn = undefined;
};

createInterface({ input: process.stdin }).on("line", (line) => {
	const message = JSON.parse(line);
	if (process.env.FAKE_ACP_LOG) appendFileSync(process.env.FAKE_ACP_LOG, `${line}\n`);
	const { id, method, params } = message;
	if (method === undefined) {
		const { outcome, optionId } = message.result.outcome;
		if (turn === undefined) return;
		say(outcome === "cancelled" ? "cancelled" : optionId);
		return end(outcome === "cancelled" ? "cancelled" : "end_turn");
	}
	switch (method) {
		case "initialize":
			return send({
				id,
				result: {
					protocolVersion: 1,
					agentCapabilities: {
						loadSession: caps !== "none",
						sessionCapabilities: caps === "resume" ? { resume: {} } : {},
					},
				},
			});
		case "session/new":
			// A notification no conversation shows, as the adapters send.
			send({ method: "quota/status_update", params: { pools: [] } });
			if (process.env.FAKE_ACP_SIGNED_OUT)
				return send({ id, error: { code: -32000, message: "Authentication required" } });
			return send({ id, result: { sessionId: "s1", configOptions: configOptions() } });
		case "session/resume":
			if (process.env.FAKE_ACP_LOST) return lost(id);
			return send({ id, result: { configOptions: configOptions() } });
		case "session/load":
			if (process.env.FAKE_ACP_LOST) return lost(id);
			update({ sessionUpdate: "user_message_chunk", content: { type: "text", text: "old question" } });
			say("old answer");
			return send({ id, result: { configOptions: configOptions() } });
		case "session/set_config_option":
			model.value = params.value;
			send({ id, result: { configOptions: configOptions() } });
			if (askLater) ask("rm -rf build");
			askLater = false;
			return;
		case "session/cancel":
			if (turn !== undefined) end("cancelled");
			return;
		case "session/prompt": {
			turn = id;
			const text = params.prompt.at(-1).text;
			if (text === "crash") return process.exit(3);
			if (text === "hang") return say("on it");
			if (text === "refuse")
				return send({
					id,
					error: { code: -32603, message: "Internal error", data: { message: "model not allowed" } },
				});
			if (text === "ask") return ask("rm -rf build");
			if (text === "ask long") return ask("x".repeat(70_000));
			// Works on until a setting is set, then asks: a test sees the work before the question.
			if (text === "ask later") {
				askLater = true;
				return say("on it");
			}
			// As Codex asks for a file change: the change came with the call, the question names only its files.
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
			if (text === "tool") {
				update({
					sessionUpdate: "tool_call",
					toolCallId: "t1",
					title: "Run tests",
					kind: "execute",
					status: "in_progress",
					rawInput: { command: "npm test" },
				});
				update({
					sessionUpdate: "tool_call_update",
					toolCallId: "t1",
					status: "completed",
					content: [{ type: "content", content: { type: "text", text: "ok" } }],
				});
				update({
					sessionUpdate: "tool_call",
					toolCallId: "t2",
					title: "Odd tool",
					kind: "made-up",
					status: "failed",
				});
				return end("end_turn");
			}
			update({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "hm" } });
			say("Hel");
			say("lo");
			return end("end_turn");
		}
	}
});
