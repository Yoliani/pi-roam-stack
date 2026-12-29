// A chat's subagents of its harness while it works: what is known of each, and what each did since it was last stored.
// Of what was stored nothing stays here but the calls that are still open, so many of them weigh little. Knows nothing of
// Pi or of storage: `own-doc.ts` takes what is new.

import { asRecord, asText, type Json } from "../acp/acp.ts";
import { contentOf, rawOutputOf, terminalOf } from "../acp/told.ts";
import { type Entry, TOOL_KINDS, type ToolKind } from "../contract.ts";
import type { HarnessId } from "../harnesses.ts";
import { isAtWork, type OwnAgent } from "./own.ts";
import type { OwnNews } from "./own-reading.ts";
import { selectIn } from "./reading.ts";

/** The most of them a chat keeps; the oldest that are done go first. */
export const AGENTS_MAX = 200;
/** The most lines kept of one, and the longest of its texts. */
export const ENTRIES_MAX = 400;
const TEXT_MAX = 20_000;
const OUTPUT_MAX = 6_000;
const NAME_MAX = 200;

const cut = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max)}…`);

type Child = {
	/** The harness's id for it. */
	readonly session: string;
	row: OwnAgent;
	/** The number of its next line. */
	next: number;
	/** Its lines that may change, or weren't stored yet, by number. */
	readonly lines: Map<number, Entry>;
	readonly dirty: Set<number>;
	/** The number of each open call and of each message, by the harness's id for it. */
	readonly calls: Map<string, number>;
	readonly sent: Map<string, number>;
};

/** What is stored of one, beside its lines. */
export type KeptAgent = { readonly session: string; readonly next: number; readonly row: OwnAgent };
export type OwnChange = {
	readonly agents: readonly KeptAgent[];
	readonly made: number;
	readonly lines: ReadonlyMap<string, readonly (readonly [number, Entry])[]>;
	readonly gone: readonly string[];
};

const OPEN = ["pending", "running"];
const STATUS: Readonly<Record<string, string | undefined>> = {
	in_progress: "running",
	completed: "done",
	failed: "error",
};

export class OwnAgents {
	/** By the harness's id. */
	readonly #children = new Map<string, Child>();
	#made = 0;
	#isNew = false;
	#gone: string[] = [];
	/** Hears that there is something new. */
	changed: () => void = () => {};

	/** What was stored: none of them works any more. */
	load(agents: readonly KeptAgent[], made: number): void {
		this.#made = made;
		for (const { session, next, row } of agents) {
			const now = isAtWork(row) ? { ...row, state: "stopped" as const, until: row.since, canStop: false } : row;
			this.#children.set(session, { ...empty(session, now), next });
		}
	}

	/** Those at work. */
	get working(): readonly OwnAgent[] {
		return [...this.#children.values()].map(({ row }) => row).filter(isAtWork);
	}

	/** One by the harness's id. */
	of(session: string): OwnAgent | undefined {
		return this.#children.get(session)?.row;
	}

	/** The harness's id of the one with our `id`. */
	sessionOf(id: string): string | undefined {
		return [...this.#children.values()].find(({ row }) => row.id === id)?.session;
	}

	/** Takes `news`; answers the subagent where it is one that wasn't there. */
	take({ child: session, parent, told, update }: OwnNews, now: number): OwnAgent | undefined {
		let child = this.#children.get(session);
		const isMade = child === undefined;
		if (child === undefined) {
			child = empty(session, {
				id: `a${++this.#made}`,
				parent: "",
				name: "",
				about: "",
				model: "",
				effort: "",
				state: "running",
				error: "",
				since: now,
				until: 0,
				canStop: false,
			});
			this.#children.set(session, child);
			this.#trim();
		}
		const { row } = child;
		if (parent !== undefined && isMade) row.parent = this.of(parent)?.id ?? "";
		if (told !== undefined) {
			row.name = cut(told.name ?? row.name, NAME_MAX);
			row.about = cut(told.about ?? row.about, NAME_MAX);
			row.model = cut(told.model ?? row.model, NAME_MAX);
			row.canStop = told.canStop ?? row.canStop;
			if (told.task !== undefined && child.next === 0)
				this.#add(child, { kind: "user", text: cut(told.task, TEXT_MAX) });
			if (told.state !== undefined) this.#is(child, told.state, told.error ?? "", now);
			if (told.result !== undefined) this.#reported(child, told.result);
		}
		if (update !== undefined) this.#did(child, update);
		this.#tell();
		return isMade ? row : undefined;
	}

	/** The subagent asks a person, or got its answer. */
	waits(session: string, isWaiting: boolean): void {
		const row = this.#children.get(session)?.row;
		if (row === undefined || !isAtWork(row)) return;
		row.state = isWaiting ? "waits" : "running";
		this.#tell();
	}

	/** A sentence of ours in its chat. */
	note(session: string, text: string): void {
		const child = this.#children.get(session);
		if (child === undefined) return;
		this.#add(child, { kind: "notice", text });
		this.#tell();
	}

	/** The harness is gone, and with it whatever still worked: `why`. */
	ended(why: string, now: number): void {
		for (const child of this.#children.values()) if (isAtWork(child.row)) this.#is(child, "stopped", why, now);
		this.#tell();
	}

	/** What a call of one of them was asked to do, as it told it. */
	inputOf(session: string, call: string): string {
		const child = this.#children.get(session);
		const entry = child?.lines.get(child.calls.get(call) ?? -1);
		return entry?.kind === "tool" ? (entry.input ?? "") : "";
	}

	/** What is new since the last time; `undefined`: nothing. */
	drain(): OwnChange | undefined {
		if (!this.#isNew) return undefined;
		this.#isNew = false;
		const lines = new Map<string, [number, Entry][]>();
		for (const child of this.#children.values()) {
			if (child.dirty.size === 0) continue;
			lines.set(
				child.row.id,
				[...child.dirty].sort((a, b) => a - b).map((n) => [n, { ...child.lines.get(n)! }]),
			);
			child.dirty.clear();
			// What can't change any more is stored now: only the last line may grow, and an open call may end.
			for (const [n, entry] of child.lines)
				if (n !== child.next - 1 && !(entry.kind === "tool" && OPEN.includes(entry.status))) child.lines.delete(n);
			for (const known of [child.calls, child.sent])
				for (const [id, n] of known) if (!child.lines.has(n) && known.size > ENTRIES_MAX) known.delete(id);
		}
		const agents = [...this.#children.values()].map(({ session, next, row }) => ({ session, next, row: { ...row } }));
		return { agents, made: this.#made, lines, gone: this.#gone.splice(0) };
	}

	#tell(): void {
		this.#isNew = true;
		this.changed();
	}

	#trim(): void {
		for (const [session, { row }] of this.#children) {
			if (this.#children.size <= AGENTS_MAX) return;
			if (isAtWork(row)) continue;
			this.#children.delete(session);
			this.#gone.push(row.id);
		}
	}

	#is(child: Child, state: OwnAgent["state"], error: string, now: number): void {
		const { row } = child;
		const wasAtWork = isAtWork(row);
		row.state = state;
		row.error = cut(error, 1_000);
		if (isAtWork(row)) {
			if (!wasAtWork || row.until !== 0) row.since = now;
			row.until = 0;
			return;
		}
		if (row.until === 0) row.until = now;
		row.canStop = false;
		for (const [n, entry] of child.lines)
			if (entry.kind === "tool" && OPEN.includes(entry.status))
				this.#set(child, n, { ...entry, status: "cancelled" });
	}

	#add(child: Child, entry: Entry): number {
		const n = child.next++;
		this.#set(child, n, entry);
		return n;
	}

	#set(child: Child, n: number, entry: Entry): void {
		child.lines.set(n, entry);
		child.dirty.add(n);
	}

	/** Its last words, where the harness tells them apart and it didn't say them itself. */
	#reported(child: Child, text: string): void {
		const last = child.lines.get(child.next - 1);
		if (last?.kind === "agent" && last.text.trim().endsWith(text.trim())) return;
		this.#add(child, { kind: "agent", text: cut(text, TEXT_MAX) });
	}

	#did(child: Child, update: Json): void {
		const text = asText(asRecord(update.content).text);
		switch (update.sessionUpdate) {
			case "agent_message_chunk":
				this.#said(child, "agent", text);
				break;
			case "agent_thought_chunk":
				this.#said(child, "thought", text);
				break;
			case "tool_call":
			case "tool_call_update":
				this.#called(child, update);
				break;
			case "session_message":
			case "session_message_chunk":
				this.#sent(child, update);
				break;
			case "config_option_update": {
				const model = selectIn(update.configOptions, "model");
				const effort = selectIn(update.configOptions, "thought_level");
				const named = (one: typeof model) =>
					cut(one?.choices.find(({ value }) => value === one.current)?.name ?? one?.current ?? "", NAME_MAX);
				if (model !== undefined) child.row.model = named(model);
				if (effort !== undefined) child.row.effort = named(effort);
			}
		}
	}

	#said(child: Child, kind: "agent" | "thought", text: string): void {
		if (text === "") return;
		const at = child.next - 1;
		const last = child.lines.get(at);
		if (last?.kind !== kind) this.#add(child, { kind, text: cut(text, TEXT_MAX) });
		else if (last.text.length < TEXT_MAX) this.#set(child, at, { kind, text: cut(last.text + text, TEXT_MAX) });
	}

	/** A message between it and the one it works for, whole or piece by piece. */
	#sent(child: Child, update: Json): void {
		const isPiece = update.sessionUpdate === "session_message_chunk";
		const text = isPiece
			? asText(asRecord(update.content).text)
			: (Array.isArray(update.content) ? update.content : [])
					.map((part) => asText(asRecord(part).text))
					.join("\n\n");
		if (text === "") return;
		const id = asText(update.messageId);
		const at = child.sent.get(id);
		const before = at === undefined ? undefined : child.lines.get(at);
		// A message told again, whole, is the same one.
		if (at !== undefined && before === undefined) return;
		if (at !== undefined && before !== undefined && "text" in before) {
			this.#set(child, at, { ...before, text: cut(isPiece ? before.text + text : text, TEXT_MAX) });
			return;
		}
		const isIts = update.senderSessionId === child.session;
		const other = isIts ? this.of(asText(update.recipientSessionId)) : undefined;
		const entry: Entry =
			// What it asks one under it is a step of its own, not something it says.
			other !== undefined
				? {
						kind: "tool",
						call: `to-${id}`,
						title: other.name || "Subagent",
						tool: "think",
						status: "done",
						output: "",
						input: cut(text, OUTPUT_MAX),
					}
				: { kind: isIts ? "agent" : "user", text: cut(text, TEXT_MAX) };
		child.sent.set(id, this.#add(child, entry));
	}

	#called(child: Child, update: Json): void {
		const call = asText(update.toolCallId);
		const at = child.calls.get(call);
		const was = at === undefined ? undefined : child.lines.get(at);
		// It ended and is stored: nothing more is expected of it.
		if (at !== undefined && was?.kind !== "tool") return;
		const before = was?.kind === "tool" ? was : undefined;
		const more = terminalOf(update);
		const output = contentOf(update.content) || (more && (before?.output ?? "") + more) || rawOutputOf(update);
		const asked = update.rawInput === undefined ? "" : JSON.stringify(update.rawInput, null, 2);
		const input = asked === "{}" ? "" : cut(asked, OUTPUT_MAX);
		const status = asText(update.status);
		const kind = asText(update.kind);
		const next: Entry = {
			kind: "tool",
			call,
			title: cut(asText(update.title) || before?.title || asText(update.name), 1_000),
			tool: (TOOL_KINDS as readonly string[]).includes(kind) ? (kind as ToolKind) : (before?.tool ?? "other"),
			status: STATUS[status] ?? (status || before?.status || "pending"),
			output: cut(output, OUTPUT_MAX) || before?.output || "",
			...((input || before?.input) && { input: input || before?.input }),
		};
		if (at === undefined) child.calls.set(call, this.#add(child, next));
		else this.#set(child, at, next);
	}
}

const empty = (session: string, row: OwnAgent): Child => ({
	session,
	row,
	next: 0,
	lines: new Map(),
	dirty: new Set(),
	calls: new Map(),
	sent: new Map(),
});

/** The mode a subagent says it works in, where it says so. */
export const modeIn = (update: Json): string =>
	update.sessionUpdate === "current_mode_update"
		? asText(update.currentModeId)
		: update.sessionUpdate === "config_option_update"
			? (selectIn(update.configOptions, "mode")?.current ?? "")
			: "";

/** Which harness says who calls a tool of ours. */
export const namesCaller = (harness: HarnessId): boolean => harness === "claude-code" || harness === "codex";
