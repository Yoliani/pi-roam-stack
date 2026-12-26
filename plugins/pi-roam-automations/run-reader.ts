// What became of a run, read from its conversation on the session's worker, for the server alone. A run is its task's
// entry and what follows it, up to the next input that is somebody else's: in a session that goes on with other work, a
// later answer is not this run's.

import {
	type Admission,
	AssistantEntry,
	allow,
	type Context,
	constant,
	deny,
	type FacetHost,
	type PiRoamPrincipal,
	SessionRequests,
	until,
} from "@earendil-works/pi-roam/v1";
import { conversationId, drawnInput, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { LiveDoc, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { RunEntry, RunReader, type Seen } from "./own.ts";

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
			/** Whether the session still waits for a person's answer to something it asked since `since`; asked as its worker. */
			const asksSince = (since: number, context: Context): Promise<boolean> =>
				runtime.value.host.root(async (root) => {
					const requests = await root.get(SessionRequests, { session });
					// The newest first.
					const { rows } = await requests.page({ closed: false, limit: 1 }, root);
					return rows.some(({ raisedAt }) => raisedAt >= since);
				}, context);
			return {
				look: async ({ conversation, run, since }, ctx) => {
					const open = (await until(harness, (value) => value !== undefined, ctx))!;
					const found = await open.durable.conversation(conversationId(conversation), ctx);
					if (found === undefined) return { state: "absent", ...NOTHING };
					const { live, after } = await found.commit(async (tx) => {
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
					return seenIn(live, after, await asksSince(since, ctx));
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

/** An entry after the run's task: somebody's input, an answer that ended a run, or something in between. */
export type Said =
	| { readonly kind: "input" }
	| { readonly kind: "answer"; readonly text: string; readonly model: string }
	| { readonly kind: "step"; readonly model: string };

type Entry = NonNullable<Parameters<typeof AssistantEntry.is>[0]>;

/** Whether `entry` is the task of run `run`. */
function isTaskOf(run: string, entry: Entry): boolean {
	if (entry.kind !== RunEntry.kind) return false;
	const data = drawnInput(entry)?.data;
	return typeof data === "object" && data !== null && "run" in data && data.run === run;
}

function saidIn(entry: Entry): Said {
	if (inputAuthor(entry) !== undefined) return { kind: "input" };
	if (!AssistantEntry.is(entry)) return { kind: "step", model: "" };
	const message = entry.model?.[0];
	if (message?.role !== "assistant") return { kind: "step", model: "" };
	const text = message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
	return message.stopReason === "stop" && text.trim() !== ""
		? { kind: "answer", text: text.trim().slice(0, ANSWER_MAX), model: message.model }
		: { kind: "step", model: message.model };
}

const NOTHING = { answer: "", reason: "", detail: "", model: "" } as const;

/** What `live` and the entries `after` the run's task say (`undefined`: its task isn't there); `asks`: it waits for a person. */
export function seenIn(live: Live, after: readonly Said[] | undefined, asks: boolean): Seen {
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
	if (movedOn) return { state: "answered", ...now };
	if (asks) return { state: "waiting", ...now };
	if (live.running) return { state: "working", ...now };
	if (answer !== undefined && live.reason === "") return { state: "answered", ...now };
	if (live.reason === "aborted") return { state: "stopped", ...now };
	if (live.reason !== "") return { state: "failed", ...now, reason: live.reason, detail: live.detail };
	return { state: "quiet", ...now };
}
