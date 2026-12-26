// The last look at a session before it is archived, on its own worker, for the server alone: what no list says. Whether
// anything runs, waits or is to come in any of its conversations, what its agents used that may still run, and whether
// its last answer asks something. What can't be read counts as a reason to leave it.

import {
	type Admission,
	AssistantEntry,
	agentTool,
	allow,
	constant,
	deny,
	type FacetHost,
	type PiRoamPrincipal,
	SessionRequests,
	until,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { conversationId, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import { TerminalToolsKind } from "@earendil-works/pi-roam/v1/terminals";
import { InboxDoc, LiveDoc, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { LastLook } from "./own.ts";
import { endsAsking, inOrder, type Reason } from "./reasons.ts";

const PAGE = 100;
/** How far a conversation is read, in pages; one longer than that is left. */
const PAGES = 500;

/** How long a worker just started may take to come to rest, in ms. */
const SETTLE = 5_000;

const SERVER: Admission<Record<string, never>> = allow({});
const NOT_SERVER: Admission<never> = deny("tidy: only the server looks at a session for this");

/** The terminal tools that start something: called by the model, or by a script, whose result lists its calls. */
const TERMINAL = new RegExp(["open", "send"].map((verb) => agentTool(TerminalToolsKind.name, verb)).join("|"));
/**
 * The tools that set a timer for their own session in badlogic's Automation plugin, which lists its schedules to nobody.
 * Only these make one, so a session without such a call has none.
 */
const SCHEDULE = /badlogic__automation__tools__(schedule|change|resume)/;

type Entry = NonNullable<Parameters<typeof AssistantEntry.is>[0]>;

export function serveLastLook(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		LastLook,
		({ session }, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const settings = self.registry(SessionSettings);
			const runtime = self.registry(WorkerRuntime);
			return {
				look: async (_args, ctx) => {
					const open = (await until(harness, (value) => value !== undefined, ctx))!;
					const known = await until(settings, (value) => value !== undefined, ctx);
					if (known?.known !== true) return { why: ["working"], machines: [] };
					const found = new Set<Reason>();
					// A worker just started settles first: what is still at it after that is work.
					const settled = until(
						open.active,
						(active) => !active,
						withAbortSignal(AbortSignal.timeout(SETTLE), ctx),
					);
					if (!(await settled.then(() => true).catch(() => false))) found.add("working");
					ctx.abortSignal?.throwIfAborted();
					if (open.deadline.value.wakeAt !== undefined) found.add("wakes");
					const waits = await runtime.value.host.root(async (root) => {
						const requests = await root.get(SessionRequests, { session });
						return (await requests.page({ closed: false, limit: 1 }, root)).rows.length > 0;
					}, ctx);
					if (waits) found.add("asks");
					for (const key of new Set([known.main, ROOT_MAIN, ...known.conversations.keys()])) {
						const conversation = await open.durable.conversation(conversationId(key), ctx);
						if (conversation === undefined) {
							// The root one is there from the start; another may have ended.
							if (key === known.main) found.add("working");
							continue;
						}
						const isMain = key === known.main;
						const { id } = conversation;
						const seen = await conversation.commit(async (tx) => {
							const why: Reason[] = [];
							const { run, runFailure } = await tx.doc(LiveDoc, id);
							if (run !== undefined) why.push("working");
							if ((await tx.doc(InboxDoc, id)).items.length > 0) why.push("working");
							if (isMain && runFailure !== undefined && runFailure.reason !== "aborted") why.push("failed");
							let at: Parameters<typeof tx.scanEntries>[2];
							let spoken = !isMain;
							for (let page = 0; ; page++) {
								if (page === PAGES) return [...why, "terminal" as const];
								const { items, next } = await tx.scanEntries(
									{ conversationId: id, order: "descending" },
									PAGE,
									at,
								);
								for (const entry of items) {
									if (calls(TERMINAL, entry)) why.push("terminal");
									if (calls(SCHEDULE, entry)) why.push("wakes");
									if (spoken) continue;
									const said = lastWords(entry);
									if (said === undefined) continue;
									spoken = true;
									if (said.asks) why.push("question");
								}
								if (next === undefined) return why;
								at = next;
							}
						}, ctx);
						for (const reason of seen) found.add(reason);
					}
					const works = [known.location, ...[...known.conversations.values()].map(({ location }) => location)];
					return { why: inOrder(found), machines: [...new Set(works.flatMap((at) => at?.machine ?? []))] };
				},
			};
		},
		{ admit: (_params, principal) => constant(principal.kind === "server" ? SERVER : NOT_SERVER) },
	);
}

const calls = (tools: RegExp, entry: Entry): boolean =>
	(entry.model ?? []).some(
		(message) =>
			(message.role === "assistant" || message.role === "toolResult") && tools.test(JSON.stringify(message)),
	);

/** Whether `entry` is the last thing said, by somebody or as an answer, and asks something; `undefined`: neither. */
function lastWords(entry: Entry): { readonly asks: boolean } | undefined {
	if (inputAuthor(entry) !== undefined) return { asks: false };
	if (!AssistantEntry.is(entry)) return undefined;
	const message = entry.model?.[0];
	if (message?.role !== "assistant") return undefined;
	const text = message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
	return text.trim() === "" ? undefined : { asks: endsAsking(text) };
}
