// What a harness tells of its own subagents, read alike from each of them. All do it in their own way, and only once the
// client says that it understands (`toldOwn`):
//   Claude Code, Codex  ACP's child sessions: `subagent_update` on the parent, then the child's updates under its own id
//   OpenCode            a notification of its own, `opencode/session/child_update`
//   Devin               marks on the updates of the one session, `cognition.ai/subagent_…`
//   Antigravity         a call that starts them, and their calls with the child's id before each call's
// Where a harness says less, less is known. The marks of the last two are those T3 Code reads.

import { asList, asRecord, asText, type Json } from "../acp/acp.ts";
import type { HarnessId } from "../harnesses.ts";
import type { OwnState } from "./own.ts";

/** What is new of a subagent: `child`, the harness's id for it; `parent`, that of the one it is under (`""`: the chat). */
export type OwnNews = {
	readonly child: string;
	readonly parent?: string;
	readonly told?: {
		readonly name?: string;
		readonly about?: string;
		readonly task?: string;
		readonly model?: string;
		readonly state?: OwnState;
		readonly error?: string;
		readonly result?: string;
		readonly canStop?: boolean;
	};
	/** Something it did or said, as ACP has it. */
	readonly update?: Json;
};
/** `isChats`: the chat itself shows this too, as it did before. */
export type OwnRead = { readonly news: readonly OwnNews[]; readonly isChats: boolean };

const CHATS: OwnRead = { news: [], isChats: true };

const CHILD_UPDATE = "opencode/session/child_update";
const CHILD_SESSION = "opencode/child-session";
const DEVIN = "cognition.ai/subagent_";

/** What each needs to be told before it tells: parts of the client's capabilities. */
export const TELL_OWN: Readonly<Record<HarnessId, Json>> = {
	"claude-code": { subagents: {} },
	codex: { subagents: {} },
	opencode: { _meta: { "opencode/child-session-updates": true } },
	devin: { _meta: { "cognition.ai/subagentSupport": true } },
	antigravity: {},
};

/** `found` without what isn't there: a patch says only what changed. */
const only = <T extends object>(found: { [K in keyof T]: T[K] | undefined }): T =>
	Object.fromEntries(Object.entries(found).filter(([, value]) => value !== undefined)) as T;

const worded = (value: unknown): string | undefined =>
	typeof value === "string" && value.trim() !== "" ? value : undefined;

const UUID = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):(.+)$/is;
const LAUNCH = /^run(ning)? (start_subagent|invoke_subagent|swarm)\??$/i;

export class OwnReader {
	readonly #harness: HarnessId;
	/** Antigravity's: what was started and isn't known by an id yet, and the ids. */
	#started: { readonly call: string; readonly name: string; readonly task: string }[] = [];
	readonly #ids = new Set<string>();

	constructor(harness: HarnessId) {
		this.#harness = harness;
	}

	/** Reads a `session/update` of `session`, where the chat's own is `root`. */
	update(update: Json, session: string, root: string): OwnRead {
		switch (this.#harness) {
			case "claude-code":
			case "codex":
				return sessions(update, session, root);
			case "devin":
				return marks(update);
			case "antigravity":
				return this.#calls(update, root);
			case "opencode":
				return CHATS;
		}
	}

	/** Reads another notification; `undefined`: it tells nothing of a subagent. */
	told(method: string, params: Json): readonly OwnNews[] | undefined {
		if (this.#harness !== "opencode" || method !== CHILD_UPDATE) return undefined;
		const child = asText(params.childSessionId);
		if (child === "") return [];
		const parent = asText(params.parentSessionId);
		const at = { child, parent: parent === params.rootSessionId ? "" : parent };
		const name = worded(params.title);
		if (params.type === "status")
			return [
				{
					...at,
					told: only({
						name,
						state: STATUS[asText(params.status)],
						error: worded(asRecord(params.error).message),
					}),
				},
			];
		const update = { ...asRecord(params.update) };
		// It puts the subagent's name before each of its calls.
		if (name !== undefined && asText(update.title).startsWith(`${name}: `))
			update.title = asText(update.title).slice(name.length + 2);
		return [{ ...at, ...(name !== undefined && { told: { name } }), update }];
	}

	/** Which subagent asks in `request`; `undefined`: the chat's own harness. */
	asks(request: Json, root: string): string | undefined {
		const call = asRecord(request.toolCall);
		switch (this.#harness) {
			case "claude-code":
			case "codex": {
				const session = asText(request.sessionId);
				return session === "" || session === root ? undefined : session;
			}
			case "opencode":
				return worded(asRecord(asRecord(call._meta)[CHILD_SESSION]).id);
			case "devin":
				return under({ ...asRecord(request._meta), ...asRecord(call._meta) });
			case "antigravity":
				return forwarded(call, root)?.child;
		}
	}

	/** The turn is over: of what was started and never told of again nothing more is to come. */
	over(): readonly OwnNews[] {
		this.#started = [];
		// Antigravity doesn't say when one is done.
		return this.#harness === "antigravity" ? [...this.#ids].map((child) => ({ child, told: { state: "done" } })) : [];
	}

	/** Antigravity's: the call that starts some, and the calls of those that work. */
	#calls(update: Json, root: string): OwnRead {
		const own = forwarded(update, root);
		if (own !== undefined) {
			const { child, call } = own;
			const isNew = !this.#ids.has(child);
			this.#ids.add(child);
			const news: OwnNews = { child, update: { ...update, toolCallId: call } };
			if (!isNew) return { news: [news], isChats: false };
			// Which of several it is, it doesn't say: then it gets no name, rather than a wrong one.
			const [first, second] = this.#started;
			const known = first !== undefined && second === undefined ? first : undefined;
			if (known !== undefined) this.#started = [];
			return {
				news: [{ ...news, told: { state: "running", ...(known && { name: known.name, task: known.task }) } }],
				isChats: false,
			};
		}
		const isMcp = asRecord(update._meta).is_mcp_tool_call === true;
		const call = asText(update.toolCallId);
		if (!isMcp && LAUNCH.test(asText(update.title).trim()) && !this.#started.some((one) => one.call === call)) {
			const input = asRecord(update.rawInput);
			const all = Array.isArray(input.Subagents) ? asList(input.Subagents) : [input];
			for (const one of all) {
				const name = worded(one.Role) ?? worded(one.name);
				const task = worded(one.Prompt) ?? worded(one.brief) ?? "";
				if (name !== undefined) this.#started.push({ call, name: name.replace(/^@/, ""), task });
			}
		}
		return CHATS;
	}
}

/** The subagent's id and its own call's in a call Antigravity passes on. */
function forwarded(call: Json, root: string): { child: string; call: string } | undefined {
	const [, child = "", own = ""] = UUID.exec(asText(call.toolCallId)) ?? [];
	return child === "" || child.toLowerCase() === root.toLowerCase() ? undefined : { child, call: own };
}

const STATUS: Readonly<Record<string, OwnState | undefined>> = {
	created: "running",
	running: "running",
	completed: "done",
	interrupted: "stopped",
	failed: "failed",
};

/** ACP's child sessions. */
function sessions(update: Json, session: string, root: string): OwnRead {
	const parent = session === root ? "" : session;
	if (update.sessionUpdate === "subagent_update") {
		const child = asText(update.sessionId);
		if (child === "") return { news: [], isChats: false };
		const { state, capabilities } = update;
		const { is, error } = stateOf(state);
		return {
			news: [
				{
					child,
					parent,
					told: only({
						name: worded(update.title),
						about: worded(update.description),
						state: is,
						error,
						// Left out: as before. `null` or without it: not any more.
						canStop: capabilities === undefined ? undefined : asRecord(capabilities).cancel != null,
					}),
				},
			],
			isChats: false,
		};
	}
	if (parent !== "") return { news: [{ child: session, update }], isChats: false };
	// The task it gave one, and the report it got: they stand in that one's own chat.
	return asText(update.sessionUpdate).startsWith("session_message") ? { news: [], isChats: false } : CHATS;
}

function stateOf(state: unknown): { readonly is?: OwnState; readonly error?: string } {
	const { state: is, stopReason, error } = asRecord(state);
	switch (is) {
		case "running":
			return { is: "running" };
		case "requires_action":
			return { is: "waits" };
		case "unknown":
			return { is: "unknown" };
		case "idle": {
			const why = worded(asRecord(error).message);
			if (why !== undefined || stopReason === "error") return { is: "failed", ...(why && { error: why }) };
			return { is: stopReason === "cancelled" ? "stopped" : "done" };
		}
		default:
			return {};
	}
}

/** Devin's marks. */
const under = (meta: Json): string | undefined => {
	const id = worded(asRecord(meta[`${DEVIN}context`]).parentAgentId);
	return id === "root" ? undefined : id;
};
function marks(update: Json): OwnRead {
	const meta = asRecord(update._meta);
	const parent = under(meta);
	const [started, completed] = [asRecord(meta[`${DEVIN}started`]), asRecord(meta[`${DEVIN}completed`])];
	const news: OwnNews[] = [];
	if (parent !== undefined) news.push({ child: parent, update });
	const child = worded(completed.agentId) ?? worded(started.agentId);
	if (child !== undefined)
		news.push({
			child,
			parent: parent ?? "",
			told: only({
				name: worded(started.title),
				about: worded(started.profile),
				task: worded(started.task),
				model: worded(started.model),
				state: completed.agentId === undefined ? "running" : completed.success === false ? "failed" : "done",
				error: completed.success === false ? worded(completed.summary) : undefined,
				result: completed.success === false ? undefined : worded(completed.summary),
			}),
		});
	return { news, isChats: parent === undefined };
}
