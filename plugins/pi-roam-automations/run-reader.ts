// What became of a run, read from its conversation on the session's worker, for the server alone. A run is its task's
// entry and what follows it, up to the next input that is somebody else's: in a session that goes on with other work, a
// later answer is not this run's.

import {
	type Admission,
	AssistantEntry,
	agentTool,
	allow,
	type Context,
	constant,
	deny,
	type FacetHost,
	type PiRoamPrincipal,
	SessionRequests,
	until,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, conversationId, drawnInput, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { type ChatData, ChatEntry } from "@earendil-works/pi-roam/v1/sessions";
import { TerminalToolsKind } from "@earendil-works/pi-roam/v1/terminals";
import { LiveDoc, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { type OpenHarness, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { type Left, RunEntry, RunReader, type Seen } from "./own.ts";

const PAGE = 100;
/** How far back a run's task is looked for, in pages. */
const PAGES = 50;
/** The longest answer kept: the session has it whole. */
const ANSWER_MAX = 2_000;

const SERVER: Admission<Record<string, never>> = allow({});
const NOT_SERVER: Admission<never> = deny("automations: only the server reads what became of a run");

export function serveRunReader(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		RunReader,
		({ session }, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const runtime = self.registry(WorkerRuntime);
			const settings = self.registry(SessionSettings);
			/**
			 * Whether an agent of the session used a terminal, by the calls in every conversation it has: Pi lists no
			 * terminals to a plugin. A run's session is all its own, so all of it counts; what can't be read counts too.
			 */
			const usedTerminal = async (main: ConversationKey, { durable }: OpenHarness, ctx: Context) => {
				const known = await until(settings, (value) => value !== undefined, ctx);
				if (known?.known !== true) return true;
				for (const key of new Set([main, known.main, ...known.conversations.keys()])) {
					const found = await durable.conversation(conversationId(key), ctx);
					if (found === undefined) return true;
					const uses = await found.commit(async (tx) => {
						let at: Parameters<typeof tx.scanEntries>[2];
						for (let page = 0; page < PAGES; page++) {
							const { items, next } = await tx.scanEntries({ conversationId: found.id }, PAGE, at);
							if (items.some(usesTerminal)) return true;
							if (next === undefined) return false;
							at = next;
						}
						return true;
					}, ctx);
					if (uses) return true;
				}
				return false;
			};
			/** When what still waits for a person's answer in the session was asked, since `since`; asked as its worker. */
			const asksSince = (since: number, context: Context): Promise<number[]> =>
				runtime.value.host.root(async (root) => {
					const requests = await root.get(SessionRequests, { session });
					// The newest 100.
					const { rows } = await requests.page({ closed: false, limit: 100 }, root);
					return rows.map(({ raisedAt }) => raisedAt).filter((at) => at >= since);
				}, context);
			/** The conversation's live state, and what was said after run `run`'s task (`undefined`: it isn't there). */
			const read = async (conversation: ConversationKey, run: string, ctx: Context) => {
				const open = (await until(harness, (value) => value !== undefined, ctx))!;
				const found = await open.durable.conversation(conversationId(conversation), ctx);
				if (found === undefined) return undefined;
				const said = await found.commit(async (tx) => {
					const live = await tx.doc(LiveDoc, found.id);
					const after: Said[] = [];
					let at: Parameters<typeof tx.scanEntries>[2];
					for (let page = 0; page < PAGES; page++) {
						const { items, next } = await tx.scanEntries(
							{ conversationId: found.id, order: "descending" },
							PAGE,
							at,
						);
						for (const entry of items) {
							if (isTaskOf(run, entry)) return { live: liveOf(live), after };
							after.unshift(saidIn(entry));
						}
						if (next === undefined) break;
						at = next;
					}
					return { live: liveOf(live), after: undefined };
				}, ctx);
				return { ...said, open };
			};
			return {
				look: async ({ conversation, run, since }, ctx) => {
					const found = await read(conversation, run, ctx);
					if (found === undefined) return { state: "absent", ...NOTHING };
					return seenIn(found.live, found.after, await asksSince(since, ctx));
				},
				unrest: async ({ conversation, run }, ctx) => {
					const found = await read(conversation, run, ctx);
					if (found === undefined) return { left: "busy" };
					const { live, after, open } = found;
					return {
						left: unrestIn(after, {
							// Any work of the session, a subagent's too.
							running: live.running || open.active.value,
							scheduled: open.deadline.value.wakeAt !== undefined,
							asks: (await asksSince(0, ctx)).length > 0,
							terminal: await usedTerminal(conversation, open, ctx),
						}),
					};
				},
			};
		},
		{ admit: (_params, principal) => constant(principal.kind === "server" ? SERVER : NOT_SERVER) },
	);
}

/** What of the conversation's live state counts, taken out of the transaction. */
type Live = { readonly running: boolean; readonly reason: string; readonly detail: string };

const liveOf = (live: { readonly run?: unknown; readonly runFailure?: { reason: string; detail?: string } }): Live => ({
	running: live.run !== undefined,
	reason: live.runFailure?.reason ?? "",
	detail: (live.runFailure?.detail ?? "").slice(0, 500),
});

/** An entry after the run's task, and when it was said (`0`: not known): somebody's input, an answer that ended a run, or something in between. */
export type Said = { readonly at: number } & SaidThing;
type SaidThing =
	| { readonly kind: "input" }
	| { readonly kind: "answer"; readonly text: string; readonly model: string; readonly asks: boolean }
	| { readonly kind: "step"; readonly model: string };

type Entry = NonNullable<Parameters<typeof AssistantEntry.is>[0]>;

/** The terminal tools that start something: called by the model, or by a script, whose result lists its calls. */
const TERMINAL = new RegExp(["open", "send"].map((verb) => agentTool(TerminalToolsKind.name, verb)).join("|"));

const usesTerminal = (entry: Entry): boolean =>
	(entry.model ?? []).some(
		(message) =>
			(message.role === "assistant" || message.role === "toolResult") && TERMINAL.test(JSON.stringify(message)),
	);

/** Whether `entry` is the task of run `run`. */
function isTaskOf(run: string, entry: Entry): boolean {
	if (entry.kind !== RunEntry.kind) return false;
	const data = drawnInput(entry)?.data;
	return typeof data === "object" && data !== null && "run" in data && data.run === run;
}

const saidIn = (entry: Entry): Said => ({ ...whatIn(entry), at: timeOf(entry) });

function timeOf(entry: Entry): number {
	// Cast: only Pi writes this kind, always with its data; it has no message for the model.
	if (entry.kind === ChatEntry.kind) return (entry.data as unknown as ChatData).sentAt;
	return entry.model?.[0]?.timestamp ?? 0;
}

function whatIn(entry: Entry): SaidThing {
	const author = inputAuthor(entry);
	// What the run's own subagents report is part of its work.
	if (author?.kind === "subagent" || author?.kind === "conversation") return { kind: "step", model: "" };
	if (author !== undefined || entry.kind === ChatEntry.kind) return { kind: "input" };
	if (!AssistantEntry.is(entry)) return { kind: "step", model: "" };
	const message = entry.model?.[0];
	if (message?.role !== "assistant") return { kind: "step", model: "" };
	const text = message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
	return message.stopReason === "stop" && text.trim() !== ""
		? { kind: "answer", text: text.trim().slice(0, ANSWER_MAX), model: message.model, asks: endsAsking(text) }
		: { kind: "step", model: message.model };
}

const NOTHING = { answer: "", reason: "", detail: "", model: "", movedOn: false } as const;

/**
 * What `live` and the entries `after` the run's task say (`undefined`: its task isn't there); `asked`: when what still
 * waits for a person in the session was asked.
 */
export function seenIn(live: Live, after: readonly Said[] | undefined, asked: readonly number[]): Seen {
	if (after === undefined) return { state: live.running ? "queued" : "absent", ...NOTHING };
	const other = after.findIndex(({ kind }) => kind === "input");
	const own = other === -1 ? after : after.slice(0, other);
	// Steered by someone meanwhile, it ends with the first answer after that.
	const answer = own.findLast((said) => said.kind === "answer") ?? after.find((said) => said.kind === "answer");
	const step = own.findLast((said) => said.kind === "step" && said.model !== "");
	const last = answer ?? step;
	const model = last !== undefined && last.kind !== "input" ? last.model : "";
	const now = { ...NOTHING, answer: answer?.text ?? "", model };
	const movedOn = other !== -1 && answer !== undefined;
	// A chat in its session answers no question of its own: one asked before the run came to its end keeps it waiting.
	const answeredItself = other !== -1 && own.some(({ kind }) => kind === "answer");
	const ended = !movedOn ? 0 : answeredItself ? after[other]!.at : answer.at;
	// Not known when: then it may well be its own.
	const over = ended === 0 ? Number.POSITIVE_INFINITY : ended;
	if (asked.some((at) => at <= over)) return { state: "waiting", ...now };
	if (movedOn) return { state: "answered", ...now, movedOn };
	if (live.running) return { state: "working", ...now };
	if (answer !== undefined && live.reason === "") return { state: "answered", ...now };
	if (live.reason === "aborted") return { state: "stopped", ...now };
	if (live.reason !== "") return { state: "failed", ...now, reason: live.reason, detail: live.detail };
	return { state: "quiet", ...now };
}

/**
 * Why a session whose run is done is not at rest, by what was said `after` the run's task; `""`: it is. Whatever isn't
 * plainly the run's own finished work leaves it as it is.
 */
export function unrestIn(
	after: readonly Said[] | undefined,
	now: { readonly running: boolean; readonly scheduled: boolean; readonly asks: boolean; readonly terminal: boolean },
): Left {
	if (now.running) return "busy";
	if (now.asks) return "asks";
	if (after === undefined || after.some(({ kind }) => kind === "input")) return "written";
	const last = after.at(-1);
	// Something came after its answer.
	if (last?.kind !== "answer") return "written";
	if (last.asks) return "asks";
	if (now.terminal) return "terminal";
	return now.scheduled ? "scheduled" : "";
}

/**
 * Whether `text` ends by asking something: a question mark in its last two paragraphs, a list counting with the one
 * before it. Those in code and addresses don't count. A question that asks nobody only leaves a session where it is.
 */
export function endsAsking(text: string): boolean {
	const plain = text
		.replace(/```[\s\S]*?(```|$)/g, " ")
		.replace(/`[^`\n]*`/g, " ")
		.replace(/https?:\/\/[^\s)>\]]+/g, " ");
	const blocks = plain.split(/\n\s*\n/).filter((block) => block.trim() !== "");
	let whole = 0;
	for (const block of blocks.reverse()) {
		if (/[?？؟]/.test(block)) return true;
		if (!/^\s*([-*+•]|\d+[.)])\s/.test(block) && ++whole === 2) return false;
	}
	return false;
}
