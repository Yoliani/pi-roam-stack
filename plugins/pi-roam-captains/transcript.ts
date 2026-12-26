// What was said in another session, for a captain: the newest first, a bounded page at a time, as quotes. It holds the
// words of people and agents and the names of the tools called, never a tool's arguments or results, or thinking.
//
// It is read as the server, through the sessions plugin's own transcript object, once it is decided that this captain
// may: a session of its crew, or one its own agent may read by its role there. No other session's transcript is
// reachable.

import {
	AssistantEntry,
	type Ctx,
	callerKeyOf,
	epochOf,
	type PiRoamPrincipal,
	type RequestId,
	type SessionId,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import { RequestOutcomeOf, type ServerRuntime, SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, ROOT_MAIN, type SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { type Said, TRANSCRIPT_MAX, type Transcript } from "./contract.ts";
import { withSession } from "./control.ts";

type Root = Ctx<PiRoamPrincipal>;

/** The most characters of one entry, and of a page, in the words quoted. */
const ENTRY_MAX = 8_000;
const PAGE_MAX = 40_000;

/** How many stored entries a look reads at once, and the most looks for a page: tool results are most of a long run. */
const LOOK = 100;
const LOOKS = 5;

/** Whether the agents of session `reader` may read session `session`: by their role there, as Pi says it now. */
export async function agentsMayRead(reader: SessionId, session: SessionId, root: Root): Promise<boolean> {
	const access = await root.get(SessionAccess, {
		session,
		callerKey: callerKeyOf({ kind: "agent", session: reader }),
	});
	const answer = await until(access.answer, () => true, root);
	return answer?.ticks.includes("read") === true;
}

/** What session `session` does now, from its row; `undefined` for none. */
export async function summaryOf(session: SessionId, root: Root): Promise<SessionSummary | undefined> {
	const [facts] = await (await root.get(Things, {})).factsOf({ rows: [session] }, root);
	// Cast: Pi checks a session's summary against its kind's.
	return (facts?.summary ?? undefined) as SessionSummary | undefined;
}

/** The page of session `session`'s main conversation before entry `before`, at most `limit` entries; `root` is the server's. */
export async function transcriptOf(
	host: ServerRuntime["host"],
	{ session, before, limit = 20 }: { readonly session: SessionId; readonly before?: number; readonly limit?: number },
	root: Root,
): Promise<Transcript> {
	const summary = await summaryOf(session, root);
	const run = summary?.run ?? "idle";
	const params = { session, conversation: summary?.main ?? ROOT_MAIN };
	const page = await withSession(host, AgentConversation, params, root, async (conversation, ctx) => {
		const read = withTicks(conversation, "read")!;
		const said: Said[] = [];
		let room = PAGE_MAX;
		let next: number | null = before ?? null;
		for (let look = 0; look < LOOKS; look++) {
			// Bounds are inclusive.
			const bound = next === null ? {} : { maxEntry: (next - 1) as EntryRecord["id"] };
			if (next !== null && next <= 1) return { said, next: null };
			const { items, more } = await read.entries({ ...bound, order: "descending", limit: LOOK }, ctx);
			// Casts: the feed's items are Durable's entries. A page comes the newest last.
			const entries = (items as EntryRecord[]).toSorted((a, b) => b.id - a.id);
			for (const entry of entries) {
				const line = lineOf(entry);
				if (line !== undefined) {
					if (said.length === Math.min(limit, TRANSCRIPT_MAX) || (line.text.length > room && said.length > 0))
						return { said, next };
					said.push(line);
					room -= line.text.length;
				}
				next = entry.id;
			}
			if (!more) return { said, next: null };
		}
		return { said, next };
	});
	return {
		state: run === "busy" ? "working" : run,
		entries: await Promise.all(page.said.map((line) => withOutcome(line, root))),
		next: page.next,
	};
}

/** How many entries back the newest answer is looked for: enough for a run full of tool calls. */
const ANSWER_ENTRIES = 100;

/** The newest answer of session `session` that ended a run, and its entry; `undefined`: none that near. */
export async function newestAnswer(
	host: ServerRuntime["host"],
	session: SessionId,
	root: Root,
): Promise<{ readonly entry: number; readonly text: string } | undefined> {
	const params = { session, conversation: (await summaryOf(session, root))?.main ?? ROOT_MAIN };
	return withSession(host, AgentConversation, params, root, async (conversation, ctx) => {
		const read = withTicks(conversation, "read")!;
		const { items } = await read.entries({ order: "descending", limit: ANSWER_ENTRIES }, ctx);
		// Casts: the feed's items are Durable's entries.
		for (const entry of (items as EntryRecord[]).toSorted((a, b) => b.id - a.id)) {
			const message = AssistantEntry.is(entry) ? entry.model?.[0] : undefined;
			if (message?.role !== "assistant" || message.stopReason !== "stop") continue;
			const text = message.content.map((part) => (part.type === "text" ? part.text : "")).join("");
			if (text.trim() !== "") return { entry: entry.id, text };
		}
		return undefined;
	});
}

/** `line` with how a request in it stands: what still waits for a person says so. */
async function withOutcome({ request, ...line }: Said & { readonly request?: RequestId }, root: Root): Promise<Said> {
	if (request === undefined) return line;
	const outcome = await until((await root.get(RequestOutcomeOf, { request })).outcome, () => true, root);
	const words = outcome.kind === "open" ? "OPEN: it still waits for a person's answer" : `closed: ${outcome.kind}`;
	return { ...line, text: `[asked a person something; ${words}]` };
}

type Line = Said & { readonly request?: RequestId };

/** What entry `entry` says; `undefined` for one without words of its own: a tool's result, a system note. */
function lineOf(entry: EntryRecord): Line | undefined {
	const { id, kind } = entry;
	const message = entry.model?.[0];
	const at = message === undefined ? null : epochOf(message.timestamp);
	if (kind === "pi.things.request") {
		// Cast: the sessions plugin writes this kind, always with the request.
		return { entry: id, at, from: "note", text: "", request: (entry.data as { request: RequestId }).request };
	}
	if (kind === "pi.compaction") return { entry: id, at, from: "note", text: "[earlier context was summarised here]" };
	if (AssistantEntry.is(entry) && message?.role === "assistant") {
		const text = message.content
			.map((part) => (part.type === "text" ? part.text : part.type === "toolCall" ? `[tool: ${part.name}]` : ""))
			.filter((words) => words.trim() !== "")
			.join("\n");
		if (text !== "") return { entry: id, at, from: "agent", text: cut(text) };
		return message.stopReason === "error" ? { entry: id, at, from: "note", text: "[this answer failed]" } : undefined;
	}
	if (message?.role !== "user") return undefined;
	const author = inputAuthor(entry);
	const content =
		typeof message.content === "string"
			? message.content
			: (author === undefined ? message.content : saidParts(message.content, entry))
					.map((part) => (part.type === "text" ? part.text : "[image]"))
					.join("\n");
	if (author === undefined) return { entry: id, at, from: "note", text: cut(content) };
	const from = author.kind === "person" || author.kind === "plugin" ? author.kind : "session";
	return { entry: id, at, from, name: author.name.slice(0, 200), text: cut(content) };
}

const cut = (text: string) => (text.length <= ENTRY_MAX ? text : `${text.slice(0, ENTRY_MAX)}\n[cut here]`);
