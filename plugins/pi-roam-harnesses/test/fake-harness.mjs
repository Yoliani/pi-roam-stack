#!/usr/bin/env node
// A stand-in harness that follows a script in its prompt, one JSON list of steps after `script:`, as the real ones talk:
//   { say }, { hold }: wait for a file, { fail, code?, data? }: end the turn with an error
//   { tool: { title, input?, output, hold?, as?, kind?, late?, diff?, fails? } }: `late`, its title comes after the call;
//     `as`: `terminal` or `raw`, where Codex tells the output of a command and of an MCP call
//   { ask, always?, ends? }: ask before a command; `ends`: a "no" ends the turn, as with Codex and OpenCode
//   { agent: [steps], title }: a subagent of its own, whose steps run while its call is open
//   { mode }: change its mode by itself
//   { tell }: a `session/update` as it is: its commands, its plan, what it used
// It has two models of its own with their efforts. FAKE_ACP_STEERS: it takes messages in the middle of a turn, and says
// them; `late` says so after 7 s, `refuses` says no, `silent` says nothing. FAKE_ACP_MODELS: its other models. FAKE_ACP_LIMITS: what it answers to `quota/status`. FAKE_ACP_NO_PICTURES: it takes none.
// Or FAKE_ACP_SCRIPTS names a file with the steps by a part of the prompt, for pictures that show plain words.
// FAKE_ACP_SLOW names a file it waits for before it opens a session.
// A prompt that says it was cut off is answered "resumed". Each request is a line of the file FAKE_ACP_LOG names.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";

const { env } = process;
const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
const update = (value) => send({ method: "session/update", params: { sessionId: "s1", update: value } });
const say = (text) => update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text } });
const log = (value) => env.FAKE_ACP_LOG && appendFileSync(env.FAKE_ACP_LOG, `${JSON.stringify(value)}\n`);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (file) => {
	while (!existsSync(file) && turn !== undefined) await wait(10);
};
const text = (words) => [{ type: "content", content: { type: "text", text: words } }];
let mode = env.FAKE_ACP_MODE ?? "auto";
const chosen = { model: "default", effort: "medium" };
const select = (id, category, values) => ({
	id,
	name: id,
	category,
	type: "select",
	currentValue: chosen[id],
	options: values.map((value) => ({ value, name: value === "default" ? "Default" : value.toUpperCase() })),
});
const configOptions = () =>
	env.FAKE_ACP_MODE === "none"
		? []
		: [
				{
					id: "mode",
					name: "Mode",
					category: "mode",
					type: "select",
					currentValue: mode,
					options: ["default", "read-only", "build", "auto"].map((value) => ({ value, name: value })),
				},
				select("model", "model", ["default", ...(env.FAKE_ACP_MODELS ?? "big,small").split(",")]),
				...(/^small/.test(chosen.model) ? [] : [select("effort", "thought_level", ["low", "medium", "high"])]),
			];
let turn;
let calls = 0;
let questions = 0;
const answers = new Map();

async function ask(about, { always, ends }) {
	const id = `q${++questions}`;
	const options = [
		{ optionId: "allow", name: "Allow", kind: "allow_once" },
		...(always ? [{ optionId: "always", name: "Always allow", kind: "allow_always" }] : []),
		{ optionId: "deny", name: "Deny", kind: "reject_once" },
	];
	send({ id, method: "session/request_permission", params: { sessionId: "s1", toolCall: about, options } });
	const option = await new Promise((resolve) => answers.set(id, resolve));
	if (option === "deny" && ends) end("cancelled");
	return option;
}

async function run(steps) {
	for (const step of steps) {
		if (turn === undefined) return;
		if (step.say !== undefined) say(step.say);
		if (step.hold !== undefined) await until(step.hold);
		if (step.mode !== undefined) {
			mode = step.mode;
			update({ sessionUpdate: "current_mode_update", currentModeId: mode });
			await wait(100);
		}
		if (step.tell !== undefined) update(step.tell);
		if (step.fail !== undefined) {
			const { fail: message, code = -32603, data } = step;
			send({ id: turn, error: { code, message, ...(data === undefined ? {} : { data }) } });
			turn = undefined;
			return;
		}
		const asks = step.ask === undefined ? undefined : { title: step.ask, input: { command: step.ask } };
		const call = step.tool ?? asks ?? (step.agent && { title: step.title, kind: "think", output: "agent done" });
		if (call === undefined) continue;
		const toolCallId = `${process.pid}-${++calls}`;
		const about = { toolCallId, title: call.title, kind: call.kind ?? "execute", rawInput: call.input };
		if (call.late) {
			update({
				sessionUpdate: "tool_call",
				toolCallId,
				title: "Terminal",
				kind: about.kind,
				rawInput: {},
				status: "pending",
			});
			await wait(50);
			update({ sessionUpdate: "tool_call_update", toolCallId, title: call.title, rawInput: call.input });
		} else update({ sessionUpdate: "tool_call", ...about, status: step.agent ? "in_progress" : "pending" });
		let failed = call.fails === true;
		if (asks !== undefined) {
			const option = await ask(about, step);
			call.output = `answered ${option}`;
			failed = option === "deny";
		}
		if (step.agent !== undefined) await run(step.agent);
		if (call.hold !== undefined) await until(call.hold);
		if (turn === undefined) return;
		const said =
			call.as === "terminal"
				? {
						content: [{ type: "terminal", terminalId: "x" }],
						_meta: { terminal_output_delta: { data: call.output } },
					}
				: call.as === "raw"
					? {
							rawOutput: { result: { content: [{ type: "text", text: call.output }] } },
							_meta: { is_mcp_tool_call: true },
						}
					: { content: [...(call.diff ? [{ type: "diff", ...call.diff }] : []), ...text(call.output ?? "")] };
		update({ sessionUpdate: "tool_call_update", toolCallId, status: failed ? "failed" : "completed", ...said });
	}
}
const end = (stopReason) => {
	if (turn === undefined) return;
	send({ id: turn, result: { stopReason } });
	turn = undefined;
};

createInterface({ input: process.stdin }).on("line", (line) => {
	const { id, method, params, result } = JSON.parse(line);
	if (method === undefined) return answers.get(id)?.(result.outcome.optionId ?? result.outcome.outcome);
	const said = params?.prompt?.at(-1).text;
	log({
		pid: process.pid,
		cwd: process.cwd(),
		method,
		mode,
		rules: env.OPENCODE_CONFIG_CONTENT !== undefined,
		...(said === undefined ? {} : { text: said }),
		...(params?.prompt?.some(({ type }) => type === "image") && {
			pictures: params.prompt.filter(({ type }) => type === "image").map(({ mimeType }) => mimeType),
		}),
		...(method === "session/set_config_option" && { set: `${params.configId}=${params.value}` }),
	});
	switch (method) {
		case "initialize":
			return send({
				id,
				result: {
					protocolVersion: 1,
					agentCapabilities: {
						sessionCapabilities: { resume: {} },
						promptCapabilities: { image: env.FAKE_ACP_NO_PICTURES === undefined },
						...(env.FAKE_ACP_LIMITS && { quota: {} }),
					},
					...(env.FAKE_ACP_STEERS && { _meta: { steering: { supported: true } } }),
				},
			});
		case "session/new":
			if (env.FAKE_ACP_SLOW && !existsSync(env.FAKE_ACP_SLOW)) {
				const timer = setInterval(() => {
					if (!existsSync(env.FAKE_ACP_SLOW)) return;
					clearInterval(timer);
					send({ id, result: { sessionId: "s1", configOptions: configOptions() } });
				}, 20);
				return;
			}
			if (env.FAKE_ACP_SIGNED_OUT) return send({ id, error: { code: -32000, message: "Authentication required" } });
			// As Claude's adapter says something of its own before any prompt.
			if (env.FAKE_ACP_NOTICE) say(env.FAKE_ACP_NOTICE);
			return send({ id, result: { sessionId: "s1", configOptions: configOptions() } });
		case "session/resume":
			return send({ id, result: { configOptions: configOptions() } });
		case "session/set_config_option":
			if (params.configId === "mode") mode = params.value;
			else chosen[params.configId] = params.value;
			return send({ id, result: { configOptions: configOptions() } });
		case "quota/status":
			return send({ id, result: JSON.parse(env.FAKE_ACP_LIMITS) });
		case "_session/steering": {
			if (env.FAKE_ACP_STEERS === "refuses") return send({ id, result: { outcome: "failed" } });
			if (turn !== undefined) say(`steered: ${said}`);
			if (env.FAKE_ACP_STEERS === "silent") return;
			const outcome = turn === undefined ? "promptRequired" : "injected";
			return void wait(env.FAKE_ACP_STEERS === "late" ? 7_000 : 0).then(() => send({ id, result: { outcome } }));
		}
		case "session/cancel":
			return end("cancelled");
		case "session/prompt": {
			turn = id;
			if (said === "crash") process.exit(3);
			const script = /cut off/.test(said) ? null : /script:(\[.*\])/s.exec(said);
			const known = env.FAKE_ACP_SCRIPTS ? JSON.parse(readFileSync(env.FAKE_ACP_SCRIPTS, "utf8")) : {};
			const planned = Object.entries(known).find(([part]) => said.includes(part))?.[1];
			const steps = /cut off/.test(said)
				? [{ say: "resumed" }]
				: planned !== undefined
					? planned
					: script === null
						? [{ say: `heard: ${said}` }]
						: JSON.parse(script[1]);
			return void run(steps).then(() => end("end_turn"));
		}
	}
});
