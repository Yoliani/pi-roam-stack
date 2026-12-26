// What a session's agents may ask: which sessions look finished, as far as their own role lets them see. It says
// nothing that is a person's alone, such as what they pinned or haven't read, and archives nothing.

import {
	type Admission,
	allow,
	callerKeyOf,
	constant,
	deny,
	epochNow,
	type FacetHost,
	invalid,
	type PiRoamPrincipal,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { judgeOf } from "./engine.ts";
import { judgedForAgents, sessionsIn } from "./facts.ts";
import { AgentTidy } from "./own.ts";
import { TidyStore } from "./store.ts";

const NOT_WORKER: Admission<never> = deny("tidy: a session's agents only");
const DAY = 24 * 60 * 60_000;
/** The most sessions one call answers. */
const LISTED = 100;

export function serveAgents(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		AgentTidy,
		(_params, _principal, { session: own }, self) => {
			const store = self.get(TidyStore, {});
			const runtime = self.registry(ServerRuntime);
			const machines = self.registry(MachineConnections);
			const callerKey = callerKeyOf({ kind: "agent", session: own });
			return {
				list: ({ place, idleDays }, ctx) =>
					runtime.value.host.root(async (root) => {
						const things = await root.get(Things, {});
						const answers = (workspace: WorkspaceId) =>
							things.answerOf({ workspace, thing: workspace, callerKey }, root);
						const now = epochNow();
						const scope = place === null ? ({ kind: "all" } as const) : ({ kind: "place", place } as const);
						const all = [];
						for (const seen of await sessionsIn(scope, root)) {
							if (seen.session === own || seen.touchedAt > now - idleDays * DAY) continue;
							// Cast: a session is a workspace, by the same id.
							const answer = await answers(seen.session as string as WorkspaceId);
							if (answer !== null) all.push(seen);
							if (all.length > LISTED) break;
						}
						const rows = await judgedForAgents(
							all.slice(0, LISTED),
							judgeOf(runtime.value, machines.value, store),
							root,
						);
						const names = new Map<string, string>();
						const sessions = [];
						for (const { session, name, place: at, touchedAt, why } of rows) {
							if (!names.has(at)) names.set(at, (await answers(at))?.name ?? "");
							sessions.push({
								session,
								name,
								place: at,
								placeName: names.get(at)!,
								lastActive: new Date(touchedAt).toISOString(),
								idleDays: Math.floor((now - touchedAt) / DAY),
								why: [...why],
							});
						}
						return { sessions, more: all.length > LISTED };
					}, ctx),
				check: ({ sessions }, ctx) =>
					runtime.value.host.root(async (root) => {
						const things = await root.get(Things, {});
						for (const session of new Set<SessionId>(sessions)) {
							if (session === own)
								throw invalid(
									"args",
									"tidy: this is your own session. Archive it with pi__sessions__session__archive.",
								);
							// Cast: a session is a workspace, by the same id.
							const workspace = session as string as WorkspaceId;
							if ((await things.answerOf({ workspace, thing: workspace, callerKey }, root)) === null)
								throw invalid("args", `tidy: there is no session ${session} that you can see`);
						}
						return null;
					}, ctx),
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "worker" ? allow({ session: principal.session }) : NOT_WORKER),
		},
	);
}
