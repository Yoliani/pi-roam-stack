#!/usr/bin/env node
// A stand-in harness that follows a script in its prompt, one JSON list of steps after `script:`, as the real ones talk:
//   { say }, { hold }: wait for a file, { fail, code?, data? }: end the turn with an error
//   { tool: { title, input?, output, hold?, as?, kind?, late?, diff?, fails? } }: `late`, its title comes after the call;
//     `as`: `terminal` or `raw`, where Codex tells the output of a command and of an MCP call
//   { ask, always?, ends? }: ask before a command; `ends`: a "no" ends the turn, as with Codex and OpenCode
//   { agent: [steps], title }: a subagent of its own, whose steps run while its call is open
//   { mode }: change its mode by itself
//   { lead: { name, arguments }, silent?, over?, gives up? }: call a tool of the MCP server it was given, over ACP, as the
//     adapters do for their harness; `silent`: it shows no step; `over`: other parts of the request; `ends`: it gives the call up
//     after so many ms; { leads: [...] }: several at once; { ask: …, lead }: after a person said yes. { mcp: { method, params } }: any request
//   { own: { name, task?, about?, model?, mode?, under?, cannotStop?, fails?, steps } }: a subagent of its own, told as that
//     harness tells them, with steps of { say, think, tool, ask, fields, hold, own, lead, mode: its own from then on };
//     `deaf`: it doesn't stop when it is told; { owns: [...] }: several at once;
//     { own: { …, behind: true, late?: […] } }: it works on while the harness does; `late`: what the harness then says and does by itself
//   { http: { path?, method?, headers?, body? } }: a request to that server over HTTP; { runs: { name, arguments } }: a tool of it from
//     a script, `times` at once, or one after another with `inTurn`; `isEnded`: the script ended before; { leak: "fail" | "crash" }: it repeats the key it was given. A `lead` with `tellsAfter`: it tells of the
//     call so many ms after making it; `isEnded`: it told its end before; `twice`: it told one and makes two.
//     FAKE_ACP_LAZY: Antigravity reaches its tools by one that calls any
//   { tell }: a `session/update` as it is: its commands, its plan, what it used
// It has two models of its own with their efforts. FAKE_ACP_STEERS: it takes messages in the middle of a turn, and says
// them; `late` says so after 7 s, `refuses` says no, `silent` says nothing. FAKE_ACP_MODELS: its other models. FAKE_ACP_LIMITS: what it answers to `quota/status`. FAKE_ACP_NO_PICTURES: it takes none.
// Or FAKE_ACP_SCRIPTS names a file with the steps by a part of the prompt, for pictures that show plain words.
// FAKE_ACP_SPEEDS: `big` has a speed too, as Codex's adapter tells it; `refuses` never leaves the normal one and says why, as
// Claude's does; `quietly` only once it works. FAKE_ACP_DEVIN: Devin has a model with its effort and speed in its ids too.
// Started with a harness's id it has that one's modes. FAKE_ACP_REFUSES: modes it doesn't offer; FAKE_ACP_STAYS: those it offers
// and refuses with why.
// FAKE_ACP_SLOW names a file it waits for before it opens a session.
// A prompt that says it was cut off is answered "resumed". Each request is a line of the file FAKE_ACP_LOG names.
// Started with the word `devin` it answers as Devin CLI 3000.18.13 did to `initialize`, `session/new` and one short prompt on
// 2026-12-28, with made-up values where those were personal; its questions and steps follow ACP, not seen from the real one:
//   { fields, message }: ask with an ACP form. { ask, options }: a permission's own options.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { request } from "node:http";

const { env } = process;
const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
const update = (value, sessionId = "s1") => send({ method: "session/update", params: { sessionId, update: value } });
const say = (text) => update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text } });
const log = (value) => env.FAKE_ACP_LOG && appendFileSync(env.FAKE_ACP_LOG, `${JSON.stringify(value)}\n`);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (file) => {
	while (!existsSync(file) && turn !== undefined) await wait(10);
};
const text = (words) => [{ type: "content", content: { type: "text", text: words } }];
const isDevin = process.argv[2] === "devin";
let mode = env.FAKE_ACP_MODE ?? (isDevin ? "accept-edits" : "auto");
const chosen = { model: "default", effort: "medium", speed: "off" };
const select = (id, category, values) => ({
	id,
	name: id,
	category,
	type: "select",
	currentValue: chosen[id],
	options: values.map((value) => ({ value, name: value === "default" ? "Default" : value.toUpperCase() })),
});
const DEVIN_MODES = [
	["accept-edits", "Code", "Write and edit code"],
	["smart", "Smart", "Auto-approve actions the model judges safe"],
	["ask", "Ask", "Answer questions without code changes"],
	["plan", "Plan", "Plan changes before implementing"],
	["bypass", "Bypass Permissions", "Auto-approve all tool calls unless your organization's policy requires approval"],
];
const speedOption = () => ({
	id: "fast-mode",
	name: "Speed",
	description: `Response speed and usage${env.FAKE_ACP_SPEEDS === "refuses" ? " — needs extra usage" : ""}`,
	category: "speed",
	type: "select",
	currentValue: chosen.speed,
	options: [
		{ value: "off", name: "Standard", description: "Default speed, normal usage" },
		{ value: "fast", name: "Fast", description: "1.5x speed, increased usage" },
	],
});
/** The modes of each harness, by the word it is started with. */
const MODES = {
	"claude-code": ["default", "acceptEdits", "plan", "auto", "bypassPermissions"],
	codex: ["read-only", "workspace-write", "agent", "agent-full-access"],
	opencode: ["build", "plan"],
	antigravity: ["default", "accept-edits", "plan", "auto"],
};
const modes = () =>
	(
		MODES[process.argv[2]] ?? ["default", "read-only", "build", "auto", "bypassPermissions", "agent-full-access"]
	).filter((one) => !(env.FAKE_ACP_REFUSES ?? "").split(",").includes(one));
const DEVIN_MODELS = [
	...(env.FAKE_ACP_DEVIN
		? [
				["gpt-9-none", "GPT-9 No Thinking", true],
				["gpt-9-low", "GPT-9 Low Thinking", true],
				["gpt-9-high", "GPT-9 High Thinking", true],
				["gpt-9-high-priority", "GPT-9 High Thinking Fast", true],
			]
		: []),
	["swe-2-flash-medium", "SWE-2 Flash Medium", false],
	["swe-1-6-slow", "SWE-1.6 Slow", true],
];
const devinOptions = () => [
	{
		id: "mode",
		name: "Session Mode",
		category: "mode",
		type: "select",
		currentValue: mode,
		options: DEVIN_MODES.map(([value, name, description]) => ({ value, name, description })),
	},
	{
		id: "model",
		name: "Model",
		description: "AI model to use",
		category: "model",
		type: "select",
		currentValue: chosen.model === "default" ? "swe-2-flash-medium" : chosen.model,
		options: DEVIN_MODELS.map(([value, name, pictures]) => ({
			value,
			name,
			_meta: { "cognition.ai/supportsImages": pictures },
		})),
	},
];
const DEVIN_COMMANDS = {
	login: "Authenticate with an API key",
	logout: "Clear authentication",
	status: "Check authentication status",
	plan: "Switch to Plan mode, or plan with a prompt",
	code: "Switch to Code mode, or run a prompt in it",
	smart: "Switch to Smart mode, or run a prompt under it",
	bypass: "Switch to Bypass Permissions mode, or run a prompt under it",
	compact: "Force conversation compaction",
	context: "Show context window usage",
	share: "Share this conversation with your team on Devin",
	handoff: "Hand this session off to a cloud Devin session",
	mcp: "List configured MCP servers and their status",
};
const tellDevin = () => {
	send({
		method: "_cognition.ai/output",
		params: { channel: "MCP: files", message: "Connecting to MCP server 'files'", level: "info", sessionId: "" },
	});
	update({ sessionUpdate: "config_option_update", configOptions: devinOptions() });
	update({ sessionUpdate: "current_mode_update", currentModeId: mode });
	update({
		sessionUpdate: "available_commands_update",
		availableCommands: Object.entries(DEVIN_COMMANDS).map(([name, description]) => ({ name, description })),
	});
};
const configOptions = () =>
	isDevin && env.FAKE_ACP_MODE !== "none"
		? devinOptions()
		: env.FAKE_ACP_MODE === "none"
			? []
			: [
					{
						id: "mode",
						name: "Mode",
						category: "mode",
						type: "select",
						currentValue: mode,
						options: [...new Set([...modes(), mode])].map((value) => ({ value, name: value })),
					},
					select("model", "model", ["default", ...(env.FAKE_ACP_MODELS ?? "big,small").split(",")]),
					...(env.FAKE_ACP_SPEEDS && /^big/.test(chosen.model) ? [speedOption()] : []),
					...(/^small/.test(chosen.model) ? [] : [select("effort", "thought_level", ["low", "medium", "high"])]),
				];
let turn;
let calls = 0;
let questions = 0;
const answers = new Map();
/** The MCP servers it was given, as declared. */
let servers = [];
const META = {
	"io.modelcontextprotocol/protocolVersion": "2026-07-28",
	"io.modelcontextprotocol/clientCapabilities": {},
	"io.modelcontextprotocol/clientInfo": { name: "fake", version: "1" },
};
/** One request to that server; its answer as ACP carries it. */
/** How each of those three tells a call of an MCP tool, as the real ones were seen to on 2026-12-29. */
const TOLD = {
	opencode: ({ name, arguments: rawInput }) => ({ name: `pi_agents_${name}`, title: `pi_agents_${name}`, rawInput }),
	// As 3000.18.13 was seen to.
	devin: ({ name, arguments: rawInput }) => ({
		title: `Calling ${name} from pi_agents`,
		rawInput,
		_meta: {
			"cognition.ai/eventType": "mcp_tool_call",
			"cognition.ai/inferenceToolName": `mcp__pi_agents__${name}`,
			"cognition.ai/toolName": `mcp__pi_agents__${name}`,
		},
	}),
	antigravity: ({ name, arguments: args }) =>
		env.FAKE_ACP_LAZY
			? {
					title: `MCP Tool ${name}`,
					kind: "execute",
					rawInput: { ServerName: "pi_agents", ToolName: name, Arguments: args },
				}
			: { title: `Run mcp_pi_agents_${name}`, rawInput: args },
};
async function mcp(method, params, over = {}, ends) {
	const id = `m${++questions}`;
	// OpenCode, Antigravity and Devin take a server over HTTP, with the headers they were given.
	if (servers[0]?.type === "http") {
		const { url, headers } = servers[0];
		const response = await fetch(url, {
			method: "POST",
			headers: {
				"content-type": "application/json",
				accept: "application/json, text/event-stream",
				...Object.fromEntries(headers.map(({ name, value }) => [name, value])),
			},
			body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
			...(ends !== undefined && { signal: AbortSignal.timeout(ends) }),
		}).catch((error) => ({ status: 0, text: async () => String(error) }));
		const words = await response.text();
		return response.status === 200 ? JSON.parse(words) : { outer: { status: response.status, words } };
	}
	const about = { serverId: servers[0]?.serverId ?? "none", requestId: `mcp:${id}`, method };
	send({ id, method: "mcp/message", params: { ...about, params: { ...params, _meta: META }, ...over } });
	if (ends !== undefined) setTimeout(() => send({ method: "$/cancel_request", params: { requestId: id } }), ends);
	return new Promise((resolve) => forms.set(id, resolve));
}
/** A call of one of its tools, with the step a harness shows for it. */
async function lead({ lead: called, silent, over, ends, asked, tellsAfter, isEnded, twice }) {
	const toolCallId = asked ?? `${process.pid}-${++calls}`;
	const about = { toolCallId, title: `mcp__pi_agents__${called.name}`, kind: "other", rawInput: called.arguments };
	const told = { ...about, ...TOLD[process.argv[2]]?.(called) };
	if (tellsAfter !== undefined)
		setTimeout(() => update({ sessionUpdate: "tool_call", ...told, status: "in_progress" }), tellsAfter);
	else if (isEnded) {
		update({ sessionUpdate: "tool_call", ...told, status: "in_progress" });
		update({ sessionUpdate: "tool_call_update", toolCallId, status: "completed" });
	} else if (!silent && !asked) {
		// OpenCode names a call first and says with what a moment later.
		const isLate = process.argv[2] === "opencode";
		update({ sessionUpdate: "tool_call", ...told, ...(isLate && { rawInput: {} }), status: "pending" });
		if (isLate)
			setTimeout(
				() =>
					update({
						sessionUpdate: "tool_call_update",
						toolCallId,
						status: "in_progress",
						rawInput: told.rawInput,
					}),
				150,
			);
	}
	if (over?.late) await wait(over.late);
	const by = { sessionId: "s1", ...(!silent && { toolCallId }), ...over };
	const [answer, other] = await Promise.all(
		(twice ? [called, called] : [called]).map((one) => mcp("tools/call", one, by, ends)),
	);
	if (other !== undefined)
		log({ led: called.name, isError: other.result.isError, words: other.result.content[0].text });
	const result = answer.result ?? { isError: true, content: [{ text: JSON.stringify(answer) }] };
	const words = result.content.map((part) => part.text).join("");
	log({ led: called.name, isError: result.isError, words });
	const status = result.isError ? "failed" : "completed";
	if (!silent) update({ sessionUpdate: "tool_call_update", toolCallId, status, content: text(words) });
}
const forms = new Map();

/** An ACP form: what came back, in words. */
async function askFields({ fields, message }) {
	const own = turn;
	const id = `f${++questions}`;
	const params = { sessionId: "s1", mode: "form", message, requestedSchema: fields };
	send({ id, method: "elicitation/create", params });
	const result = await new Promise((resolve) => forms.set(id, resolve));
	// Nothing more once its turn was stopped.
	if (turn === own) say(`form: ${JSON.stringify(result)}`);
}

async function ask(about, { always, ends, options: own }) {
	const id = `q${++questions}`;
	const options = own ?? [
		{ optionId: "allow", name: "Allow", kind: "allow_once" },
		...(always ? [{ optionId: "always", name: "Always allow", kind: "allow_always" }] : []),
		{ optionId: "deny", name: "Deny", kind: "reject_once" },
	];
	send({ id, method: "session/request_permission", params: { sessionId: "s1", toolCall: about, options } });
	const option = await new Promise((resolve) => answers.set(id, resolve));
	if (option === "deny" && ends) end("cancelled");
	return option;
}

/** What the client said it understands. */
let client = {};
let owns = 0;
const stopped = new Set();
/** A child's words and calls, as `kind` of harness tells them. */
const CHILD = {
	/** ACP's child sessions. */
	sessions: {
		is: ({ id, under, name, about, task, cannotStop }, state, error) => {
			const isNew = state === "created";
			const now =
				{ created: { state: "running" }, done: { state: "idle", stopReason: "end_turn" } }[state] ??
				(state === "failed"
					? { state: "idle", stopReason: "error", error: { code: -32603, message: error } }
					: state === "stopped"
						? { state: "idle", stopReason: "cancelled" }
						: { state });
			const labels = isNew
				? { title: name, description: about, capabilities: cannotStop ? {} : { cancel: {} } }
				: {};
			update({ sessionUpdate: "subagent_update", sessionId: id, ...labels, state: now }, under?.id ?? "s1");
			if (isNew && task)
				for (const at of [under?.id ?? "s1", id])
					update(
						{
							sessionUpdate: "session_message",
							messageId: `task-${id}`,
							senderSessionId: under?.id ?? "s1",
							recipientSessionId: id,
							content: [{ type: "text", text: task }],
						},
						at,
					);
		},
		did: ({ id }, value) => update(value, id),
		asks: ({ id }, about) => ({ sessionId: id, toolCall: about }),
	},
	opencode: {
		is: (child, state, error) =>
			child.tell({
				type: "status",
				status: { done: "completed", stopped: "interrupted" }[state] ?? state,
				...(error && { error: { message: error } }),
			}),
		did: (child, value) => {
			const named = value.toolCallId
				? {
						toolCallId: `${child.id}:${value.toolCallId}`,
						...(value.title && { title: `${child.name}: ${value.title}` }),
					}
				: {};
			child.tell({ type: "update", update: { ...value, ...named } });
		},
		asks: ({ id, name }, about) => ({
			toolCall: {
				...about,
				toolCallId: `${id}:${about.toolCallId}`,
				_meta: { "opencode/child-session": { id, title: name } },
			},
		}),
	},
	devin: {
		is: (child, state, error) => {
			const { id, name, about, task, model, under } = child;
			const context = under ? { "cognition.ai/subagent_context": { parentAgentId: under.id } } : {};
			const mark =
				state === "created"
					? {
							"cognition.ai/subagent_started": {
								agentId: id,
								title: name,
								profile: about,
								task,
								model,
								depth: 1,
							},
						}
					: {
							"cognition.ai/subagent_completed": {
								agentId: id,
								success: state === "done",
								summary: error ?? child.last,
							},
						};
			update({
				sessionUpdate: state === "created" ? "tool_call" : "tool_call_update",
				toolCallId: id,
				title: `Subagent ${name}`,
				status: state === "created" ? "in_progress" : "completed",
				_meta: { ...mark, ...context },
			});
		},
		did: ({ id }, value) =>
			update({ ...value, _meta: { ...value._meta, "cognition.ai/subagent_context": { parentAgentId: id } } }),
		asks: ({ id }, about) => ({
			toolCall: { ...about, _meta: { "cognition.ai/subagent_context": { parentAgentId: id } } },
		}),
	},
	antigravity: {
		is: ({ id, name, task, about = "research", refused }, state) => {
			if (state !== "created") return;
			const rawInput = { Prompt: task, Role: name, TypeName: about };
			const call = {
				toolCallId: `launch-${id}`,
				name: "invoke_subagent",
				title: "Run invoke_subagent",
				kind: "other",
				rawInput,
			};
			update({ sessionUpdate: "tool_call", ...call, status: "in_progress" });
			update({ sessionUpdate: "tool_call_update", ...call, status: refused ? "failed" : "completed" });
		},
		// It passes on their calls alone; 1.6.4 was seen to pass on none (`mute`).
		did: ({ id, mute }, value) =>
			!mute && value.toolCallId && update({ ...value, toolCallId: `${id}:${value.toolCallId}` }),
		asks: ({ id }, about) => ({ toolCall: { ...about, toolCallId: `${id}:${about.toolCallId}` } }),
	},
};
const kind = () => (process.argv[2] === "claude-code" || process.argv[2] === "codex" ? "sessions" : process.argv[2]);
const understands = () =>
	({
		sessions: client.subagents !== undefined,
		opencode: client._meta?.["opencode/child-session-updates"] === true,
		devin: client._meta?.["cognition.ai/subagentSupport"] === true,
		antigravity: true,
	})[kind()];

async function own(told, under) {
	const n = ++owns;
	// Another one after a restart too, as the real ones are.
	const uuid = `00000000-0000-4000-8000-${String(process.pid).padStart(8, "0")}${String(n).padStart(4, "0")}`;
	const child = { ...told, under, id: kind() === "antigravity" ? uuid : `child-${n}`, last: "" };
	child.tell = (more) =>
		send({
			method: "opencode/session/child_update",
			params: {
				rootSessionId: "s1",
				childSessionId: child.id,
				parentSessionId: under?.id ?? "s1",
				depth: under ? 2 : 1,
				title: child.name,
				...more,
			},
		});
	const as = CHILD[kind()];
	// Not told that anybody understands: its work shows as a step of the harness's, as before.
	if (!understands()) return run([{ tool: { title: child.name, kind: "think", output: "agent done" } }]);
	as.is(child, "created");
	if (child.model && kind() === "sessions")
		as.did(child, {
			sessionUpdate: "config_option_update",
			configOptions: [{ ...select("model", "model", [child.model]), currentValue: child.model }],
		});
	if (child.mode)
		as.did(child, {
			sessionUpdate: "config_option_update",
			configOptions: [
				{
					id: "mode",
					category: "mode",
					type: "select",
					currentValue: child.mode,
					options: [{ value: child.mode, name: child.mode }],
				},
			],
		});
	const isStopped = () => stopped.has(child.id) && !child.deaf;
	for (const step of child.steps ?? []) {
		if (isStopped()) break;
		if (step.mode !== undefined)
			as.did(child, {
				sessionUpdate: "config_option_update",
				configOptions: [
					{
						id: "mode",
						category: "mode",
						type: "select",
						currentValue: step.mode,
						options: [{ value: step.mode, name: step.mode }],
					},
				],
			});
		if (step.fields !== undefined) {
			const id = `f${++questions}`;
			const { sessionId = "s1", toolCall } = as.asks(child, {});
			send({
				id,
				method: "elicitation/create",
				params: {
					sessionId,
					mode: "form",
					message: step.message,
					requestedSchema: step.fields,
					_meta: toolCall._meta,
				},
			});
			const got = await new Promise((resolve) => forms.set(id, resolve));
			as.did(child, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `got ${got.action}` } });
		}
		if (step.say !== undefined) {
			child.last = step.say;
			as.did(child, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: step.say } });
		}
		if (step.think !== undefined)
			as.did(child, { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: step.think } });
		if (step.hold !== undefined) while (!existsSync(step.hold) && !isStopped()) await wait(10);
		if (step.own !== undefined) await own(step.own, child);
		const toolCallId = `c${++calls}`;
		if (step.lead !== undefined && servers[0]?.type === "http") {
			// What it calls is told as its own, unless it goes around its harness with the token.
			const { name } = step.lead;
			const told = {
				toolCallId,
				title: name,
				kind: "other",
				rawInput: step.lead.arguments,
				...TOLD[process.argv[2]](step.lead),
			};
			if (!step.unsigned) as.did(child, { sessionUpdate: "tool_call", ...told, status: "in_progress" });
			log({ ownLed: await mcp("tools/call", step.lead) });
		} else if (step.lead !== undefined) {
			const by = kind() === "sessions" && !step.unsigned ? { sessionId: child.id, toolCallId } : {};
			log({ ownLed: await mcp("tools/call", step.lead, step.unsigned === "root" ? { sessionId: "s1" } : by) });
		}
		if (step.ask !== undefined) {
			const about = { toolCallId, title: step.ask, kind: "execute", rawInput: { command: step.ask } };
			as.did(child, { sessionUpdate: "tool_call", ...about, status: "pending" });
			const id = `q${++questions}`;
			const options = [
				{ optionId: "allow", name: "Allow", kind: "allow_once" },
				{ optionId: "deny", name: "Deny", kind: "reject_once" },
			];
			if (kind() === "sessions") as.is(child, "requires_action");
			send({
				id,
				method: "session/request_permission",
				params: { sessionId: "s1", options, ...as.asks(child, about) },
			});
			const option = await new Promise((resolve) => answers.set(id, resolve));
			if (kind() === "sessions") as.is(child, "running");
			as.did(child, {
				sessionUpdate: "tool_call_update",
				toolCallId,
				status: option === "allow" ? "completed" : "failed",
				content: text(`answered ${option}`),
			});
		}
		if (step.tool !== undefined) {
			const { title, input, output, diff, kind: what = "execute" } = step.tool;
			as.did(child, {
				sessionUpdate: "tool_call",
				toolCallId,
				title,
				kind: what,
				rawInput: input,
				status: "in_progress",
			});
			if (step.tool.hold !== undefined) while (!existsSync(step.tool.hold) && !isStopped()) await wait(10);
			if (isStopped()) break;
			as.did(child, {
				sessionUpdate: "tool_call_update",
				toolCallId,
				status: "completed",
				content: [...(diff ? [{ type: "diff", ...diff }] : []), ...text(output ?? "")],
			});
		}
	}
	as.is(child, isStopped() ? "stopped" : child.fails ? "failed" : "done", child.fails);
}

async function run(steps) {
	for (const step of steps) {
		if (turn === undefined) return;
		if (step.own !== undefined) {
			const { behind, late: then } = step.own;
			const work = own(step.own).then(() => then && late(then));
			if (!behind) await work;
		}
		if (step.owns !== undefined) await Promise.all(step.owns.map((one) => own(one)));
		if (step.say !== undefined) say(step.say);
		if (step.hold !== undefined) await until(step.hold);
		if (step.mode !== undefined) {
			mode = step.mode;
			update({ sessionUpdate: "current_mode_update", currentModeId: mode });
			await wait(100);
		}
		if (step.tell !== undefined) update(step.tell);
		if (step.http !== undefined) {
			// A request to that server as somebody else would make it.
			const { url, headers } = servers[0];
			const own = Object.fromEntries(headers.map(({ name, value }) => [name.toLowerCase(), value]));
			const { path = "/mcp", method = "POST", headers: more = {}, body } = step.http;
			const text = body ?? JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
			const at = new URL(url);
			const status = await new Promise((resolve) => {
				const asked = request(
					{
						host: at.hostname,
						port: at.port,
						path,
						method,
						headers: { host: at.host, "content-type": "application/json", ...own, ...more },
					},
					(got) => {
						let said = "";
						got.on("data", (part) => {
							said += part;
						}).on("end", () => resolve([got.statusCode, said.slice(0, 200)]));
					},
				);
				asked.on("error", (error) => resolve([0, error.code]));
				asked.end(method === "GET" ? undefined : text.replace("BIG", "x".repeat(1_100_000)));
			});
			log({ http: status });
		}
		if (step.leak !== undefined) {
			// A harness that repeats what it was given: in its answer, then in an error or in its last words.
			const { value } = servers[0].headers[0];
			say(`given ${value}`);
			if (step.leak === "crash") return void process.stderr.write(`bad header ${value}\n`, () => process.exit(3));
			send({ id: turn, error: { code: -32603, message: `bad header ${value}`, data: { message: value } } });
			turn = undefined;
			return;
		}
		if (step.runs !== undefined) {
			// OpenCode's model may call tools from a script: its call says the script alone.
			const toolCallId = `${process.pid}-${++calls}`;
			const code = `await tools.pi_agents.${step.runs.name}({ name: "from a script" })`;
			update({
				sessionUpdate: "tool_call",
				toolCallId,
				name: "execute",
				title: "execute",
				kind: "other",
				rawInput: { code },
				status: "in_progress",
			});
			const end = () =>
				update({ sessionUpdate: "tool_call_update", toolCallId, status: "completed", content: text("ran") });
			if (step.isEnded) end();
			const once = async () => {
				log({ calls: step.runs.name });
				const { result } = await mcp("tools/call", step.runs);
				log({ led: step.runs.name, isError: result.isError, words: result.content[0].text });
			};
			if (step.inTurn) for (let at = 0; at < step.times; at++) await once();
			else await Promise.all(Array.from({ length: step.times ?? 1 }, once));
			if (!step.isEnded) end();
		}
		if (step.mcp !== undefined) log({ mcp: await mcp(step.mcp.method, step.mcp.params, step.over) });
		if (step.lead !== undefined && step.ask === undefined) await lead(step);
		if (step.leads !== undefined) await Promise.all(step.leads.map((one) => lead({ lead: one })));
		if (step.fields !== undefined) await askFields(step);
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
		if (step.lead !== undefined && !failed) {
			await lead({ ...step, asked: toolCallId });
			continue;
		}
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
/** What a harness says and does by itself once a subagent of its own is done, with no prompt open. */
async function late(steps) {
	for (const step of steps) {
		if (step.hold !== undefined) while (!existsSync(step.hold)) await wait(10);
		if (step.say !== undefined)
			update({
				sessionUpdate: "agent_message_chunk",
				...(step.id && { messageId: step.id }),
				content: { type: "text", text: step.say },
			});
		if (step.own !== undefined) void own(step.own);
		const toolCallId = `${process.pid}-${++calls}`;
		if (step.tool !== undefined) {
			const { title, hold, output } = step.tool;
			update({
				sessionUpdate: "tool_call",
				toolCallId,
				title,
				kind: "execute",
				rawInput: {},
				status: "in_progress",
			});
			while (hold !== undefined && !existsSync(hold)) await wait(10);
			update({ sessionUpdate: "tool_call_update", toolCallId, status: "completed", content: text(output ?? "") });
		}
		if (step.ask !== undefined) {
			const about = { toolCallId, title: step.ask, kind: "execute", rawInput: { command: step.ask } };
			update({ sessionUpdate: "tool_call", ...about, status: "pending" });
			const option = await ask(about, {});
			update({
				sessionUpdate: "tool_call_update",
				toolCallId,
				status: "completed",
				content: text(`answered ${option}`),
			});
		}
	}
	// Claude Code's adapter marks the last update of such a turn; OpenCode tells no end.
	if (process.argv[2] === "claude-code")
		update({
			sessionUpdate: "usage_update",
			used: 100,
			size: 1_000,
			_meta: { "_claude/origin": { kind: "task-notification" } },
		});
}
const end = (stopReason) => {
	if (turn === undefined) return;
	log({ pid: process.pid, cwd: process.cwd(), ended: stopReason });
	const usage = { totalTokens: 31_889, inputTokens: 31_875, outputTokens: 14, cachedReadTokens: 768 };
	const isTold = isDevin && stopReason === "end_turn";
	// The real one tells its context's use at the end, and no cost.
	if (isTold) update({ sessionUpdate: "usage_update", used: usage.totalTokens, size: 262_144 });
	send({ id: turn, result: { stopReason, ...(isTold && { usage }) } });
	turn = undefined;
};

// As the adapters read: `readline` would end a line at U+2028 too.
let rest = "";
process.stdin.setEncoding("utf8").on("data", (data) => {
	const lines = (rest + data).split("\n");
	rest = lines.pop();
	lines.forEach(heard);
});
function heard(line) {
	const { id, method, params, result, error } = JSON.parse(line);
	if (method === undefined && forms.has(id))
		return forms.get(id)(result ?? (String(id).startsWith("m") ? { outer: error } : "refused"));
	if (method === undefined) return answers.get(id)?.(result.outcome.optionId ?? result.outcome.outcome);
	const said = params?.prompt?.at(-1).text;
	if (params?.mcpServers !== undefined) servers = params.mcpServers;
	if (method === "initialize") client = params.clientCapabilities;
	log({
		pid: process.pid,
		// Every text of a prompt; `text` is the last alone.
		...(params?.prompt?.length > 1 && { texts: params.prompt.map((one) => one.text ?? one.type) }),
		cwd: process.cwd(),
		method,
		mode,
		rules: env.OPENCODE_CONFIG_CONTENT !== undefined,
		...(process.argv.includes("--dangerously-skip-permissions") && { flag: true }),
		...(said === undefined ? {} : { text: said }),
		...(params?.prompt?.some(({ type }) => type === "image") && {
			pictures: params.prompt.filter(({ type }) => type === "image").map(({ mimeType }) => mimeType),
		}),
		...(method === "initialize" && { client: params.clientCapabilities, args: process.argv.slice(2) }),
		...(params?.mcpServers !== undefined && { servers: params.mcpServers }),
		...(method === "session/cancel" && { of: params.sessionId }),
		...(method === "session/set_config_option" && { set: `${params.configId}=${params.value}` }),
	});
	switch (method) {
		case "initialize":
			if (isDevin)
				return send({
					id,
					result: {
						protocolVersion: 1,
						agentCapabilities: {
							loadSession: true,
							promptCapabilities: { image: true, audio: false, embeddedContext: true },
							mcpCapabilities: { http: true, sse: true },
							sessionCapabilities: { list: {}, delete: {}, additionalDirectories: {}, close: {} },
							auth: {},
							_meta: { "cognition.ai/midTurnPrompts": true },
						},
						authMethods: [
							{ id: "devin-browser", name: "Log in with browser", description: "Sign in via your browser" },
						],
						agentInfo: { name: "affogato", title: "Devin Agent", version: "3000.18.13" },
					},
				});
			return send({
				id,
				result: {
					protocolVersion: 1,
					agentCapabilities: {
						sessionCapabilities: { resume: {} },
						...(env.FAKE_ACP_NO_MCP === undefined && {
							mcpCapabilities: {
								http: true,
								sse: false,
								...(!["opencode", "antigravity"].includes(process.argv[2]) && { acp: true }),
							},
						}),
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
			if (isDevin) tellDevin();
			return send({ id, result: { sessionId: "s1", configOptions: configOptions() } });
		case "session/load":
			say("said before");
			if (isDevin) tellDevin();
			return send({ id, result: { configOptions: configOptions() } });
		case "session/resume": {
			// `FAKE_ACP_HOLDS`: "<harness>=<file>", which one is back only once that file is there.
			const [who, held] = (env.FAKE_ACP_HOLDS ?? "").split("=");
			const back = () => send({ id, result: { configOptions: configOptions() } });
			if (who !== process.argv[2]) return back();
			const timer = setInterval(() => {
				if (!existsSync(held)) return;
				clearInterval(timer);
				back();
			}, 20);
			return;
		}
		case "session/set_config_option":
			if (params.configId === "mode" && (env.FAKE_ACP_STAYS ?? "").split(",").includes(params.value))
				return send({ id, error: { code: -32602, message: "Bypass is turned off by its settings" } });
			if (params.configId === "mode") mode = params.value;
			else if (params.configId === "fast-mode") {
				if (env.FAKE_ACP_SPEEDS !== "refuses") chosen.speed = params.value;
			} else chosen[params.configId] = params.value;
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
			if (params.sessionId !== "s1") return void stopped.add(params.sessionId);
			return end("cancelled");
		case "session/prompt": {
			turn = id;
			if (env.FAKE_ACP_SPEEDS === "quietly" && chosen.speed !== "off") {
				chosen.speed = "off";
				update({ sessionUpdate: "config_option_update", configOptions: configOptions() });
			}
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
}
