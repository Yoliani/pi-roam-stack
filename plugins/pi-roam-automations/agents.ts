// The automations a session's agents set for that session, each call from its own worker. They only wake the session they
// were set in, so nobody gains anything by one. What starts sessions or wakes another goes to a person as a request
// (`proposal.ts`).

import {
	type Admission,
	allow,
	constant,
	deny,
	type EpochMs,
	epochNow,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { AgentAutomations, type AgentRow, type AutomationId, type Owner } from "./own.ts";
import { type AutomationRecord, AutomationStore, noAutomation, type RunRecord } from "./store.ts";
import { checkWhen, firstTime, NEVER, type When, whenText } from "./when.ts";

const NOT_WORKER: Admission<never> = deny("automations: a session's agents only");

/** The soonest an agent may have itself woken once, in ms: with one after another it could keep itself going. */
const SOONEST = 5 * 60_000;

export function serveAgents(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		AgentAutomations,
		(_params, _principal, { session }, self) => {
			const store = self.get(AutomationStore, {});
			const owner: Owner = { kind: "agent", session };
			const own = async (automation: AutomationId, ctx: Parameters<typeof store.get>[1]) => {
				const row = await store.get({ automation }, ctx);
				if (row === null || row.session !== session) throw noAutomation(automation);
				return row;
			};
			const shown = async (row: AutomationRecord, ctx: Parameters<typeof store.get>[1]) =>
				agentRow(row, await store.newest({ automation: row.automation }, ctx));
			return {
				schedule: async ({ name, task, when }, ctx) => {
					const now = epochNow();
					checkSoon(when, now);
					const target = { kind: "session", session } as const;
					return shown(
						await store.add({ owner, name, task, when, target, archive: true, request: "", now }, ctx),
						ctx,
					);
				},
				list: async (_args, ctx) => ({
					automations: await Promise.all((await store.ofOwner({ owner }, ctx)).map((row) => shown(row, ctx))),
				}),
				change: async ({ automation, ...changes }, ctx) => {
					await own(automation, ctx);
					const now = epochNow();
					if (changes.when !== undefined) checkSoon(changes.when, now);
					return shown(await store.change({ automation, now, ...changes }, ctx), ctx);
				},
				pause: async ({ automation }, ctx) => {
					await own(automation, ctx);
					return shown(await store.pause({ automation, why: "agent" }, ctx), ctx);
				},
				resume: async ({ automation }, ctx) => {
					const { paused } = await own(automation, ctx);
					// Its own pauses only: what a person or a limit stopped, a person starts again.
					if (paused !== "" && paused !== "agent")
						throw invalid(
							"args",
							`automations: it was paused (${paused}): a person resumes it, on their Automations page`,
						);
					return shown(await store.resume({ automation, now: epochNow() }, ctx), ctx);
				},
				remove: async ({ automation }, ctx) => {
					await own(automation, ctx);
					await store.remove({ automation }, ctx);
					return null;
				},
				check: async ({ when }) => {
					checkWhen(when);
					firstTime(when, epochNow());
					return null;
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "worker" ? allow({ session: principal.session }) : NOT_WORKER),
		},
	);
}

function checkSoon(when: When, now: EpochMs): void {
	checkWhen(when);
	if (when.kind === "once" && firstTime(when, now) - now < SOONEST)
		throw invalid("args", "automations: the soonest you can have yourself woken is 5 minutes from now");
}

/** Automation `row`, whose newest run is `last`, as its agents read it. */
function agentRow(row: AutomationRecord, last: RunRecord | null): AgentRow {
	const iso = (at: number) => new Date(at).toISOString();
	return {
		automation: row.automation,
		name: row.name,
		task: row.task,
		when: whenText(row.when as When),
		next: row.nextAt === NEVER ? null : iso(row.nextAt),
		paused: row.paused,
		lastRun: last === null ? null : { state: last.state, at: iso(last.at), why: last.why },
	};
}
