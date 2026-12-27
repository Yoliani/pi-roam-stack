#!/usr/bin/env node
// SPIKE. A stand-in harness that follows a script in its prompt: one JSON list of steps after `script:`.
//   { say }, { tool: { title, input, output, hold?, as? } }, { ask }: ask before running a command, { hold }: wait for a file
// A prompt that says it was cut off is answered "resumed". Each request is a line of the file FAKE_ACP_LOG names.
import { appendFileSync, existsSync } from "node:fs";
import { createInterface } from "node:readline";

const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
const update = (value) => send({ method: "session/update", params: { sessionId: "s1", update: value } });
const say = (text) => update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text } });
const log = (value) =>
	process.env.FAKE_ACP_LOG && appendFileSync(process.env.FAKE_ACP_LOG, `${JSON.stringify(value)}\n`);
const until = async (file) => {
	while (!existsSync(file) && turn !== undefined) await new Promise((resolve) => setTimeout(resolve, 10));
};
let turn;
let answered;
let calls = 0;

async function run(steps) {
	for (const step of steps) {
		if (turn === undefined) return;
		if (step.say !== undefined) say(step.say);
		if (step.hold !== undefined) await until(step.hold);
		const call =
			step.tool ?? (step.ask === undefined ? undefined : { title: "Run command", input: { command: step.ask } });
		if (call === undefined) continue;
		const toolCallId = `${process.pid}-${++calls}`;
		const about = { toolCallId, title: call.title, kind: "execute", rawInput: call.input };
		update({ sessionUpdate: "tool_call", ...about, status: "pending" });
		if (step.ask !== undefined) {
			const options = [
				{ optionId: "allow", name: "Allow", kind: "allow_once" },
				{ optionId: "deny", name: "Deny", kind: "reject_once" },
			];
			send({
				id: "q1",
				method: "session/request_permission",
				params: { sessionId: "s1", toolCall: about, options },
			});
			const option = await new Promise((resolve) => {
				answered = resolve;
			});
			call.output = `answered ${option}`;
		}
		if (call.hold !== undefined) await until(call.hold);
		if (turn === undefined) return;
		const content = [{ type: "content", content: { type: "text", text: call.output ?? "" } }];
		// As Codex's adapter tells a command's output, and an MCP call's.
		const said =
			call.as === "terminal"
				? {
						content: [{ type: "terminal", terminalId: "x" }],
						_meta: { terminal_output_delta: { data: call.output } },
					}
				: call.as === "raw"
					? { rawOutput: { result: { content: [{ type: "text", text: call.output }] } } }
					: { content };
		update({ sessionUpdate: "tool_call_update", toolCallId, status: "completed", ...said });
	}
	end("end_turn");
}
const end = (stopReason) => {
	if (turn === undefined) return;
	send({ id: turn, result: { stopReason } });
	turn = undefined;
};

createInterface({ input: process.stdin }).on("line", (line) => {
	const { id, method, params, result } = JSON.parse(line);
	if (method === undefined) return answered?.(result.outcome.optionId ?? result.outcome.outcome);
	const text = params?.prompt?.at(-1).text;
	log({ pid: process.pid, cwd: process.cwd(), method, ...(text === undefined ? {} : { text }) });
	if (method === "initialize")
		return send({ id, result: { protocolVersion: 1, agentCapabilities: { sessionCapabilities: { resume: {} } } } });
	// As Claude's adapter says something of its own before any prompt.
	if (method === "session/new" && process.env.FAKE_ACP_NOTICE) say(process.env.FAKE_ACP_NOTICE);
	if (method === "session/new") return send({ id, result: { sessionId: "s1" } });
	if (method === "session/resume") return send({ id, result: {} });
	if (method === "session/cancel") return end("cancelled");
	if (method !== "session/prompt") return;
	turn = id;
	if (text === "crash") process.exit(3);
	if (/cut off/.test(text)) return void run([{ say: "resumed" }]);
	const script = /script:(\[.*\])/s.exec(text);
	void run(script === null ? [{ say: `heard: ${text}` }] : JSON.parse(script[1]));
});
