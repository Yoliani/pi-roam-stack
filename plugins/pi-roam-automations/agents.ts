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
	forbidden,
	invalid,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { AgentAutomations, type AgentRow, type AutomationId, type Owner } from "./own.ts";
import { makerOf } from "./rights.ts";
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
			const runtime = self.registry(ServerRuntime);
			const owner: Owner = { kind: "agent", session };
			const own = async (automation: AutomationId, ctx: Parameters<typeof store.get>[1]) => {
				const row = await store.get({ automation }, ctx);
				if (row === null || row.session !== session) throw noAutomation(automation);
				return row;
			};
			const shown = async (row: AutomationRecord, ctx: Parameters<typeof store.get>[1]) =>
				agentRow(row, await store.last({ automation: row.automation }, ctx));
			return {
				schedule: async ({ name, task, when }, ctx) => {
					const now = epochNow();
					checkSoon(when, now);
					// Only where a person began the session: else runs would make sessions that set automations, without end.
					const maker = (await store.born({ session }, ctx))
						? undefined
						: await runtime.value.host.root((root) => makerOf(session, root), ctx);
					if (maker === undefined)
						throw forbidden(
							"automations: this session was started by an automation or an agent, so you can't set one by yourself " +
								"here. Use propose, with `session` for this one or `place` for new ones: a person decides.",
						);
					const target = { kind: "session", session } as const;
					return shown(
						await store.add({ owner, name, task, when, target, archive: true, maker, request: "", now }, ctx),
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
					return shown(await store.change({ automation, by: "agent", now, ...changes }, ctx), ctx);
				},
				pause: async ({ automation }, ctx) => {
					await own(automation, ctx);
					return shown(await store.pause({ automation, by: "agent" }, ctx), ctx);
				},
				resume: async ({ automation }, ctx) => {
					await own(automation, ctx);
					return shown(await store.resume({ automation, by: "agent", now: epochNow() }, ctx), ctx);
				},
				remove: async ({ automation }, ctx) => {
					await own(automation, ctx);
					await store.remove({ automation, by: "agent" }, ctx);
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
