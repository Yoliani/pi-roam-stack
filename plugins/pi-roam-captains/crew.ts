// The crew thing on the server: the captain directs its crew through it, a crew session reports through it. Each call
// is the calling session's agent's (`caller`, from the principal, never input); it is decided here, then done as the
// server through the sessions plugin's `SessionControl`, which starts the other session's worker if it is down.

import {
	type Caller,
	type Ctx,
	type FacetHost,
	forbidden,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	sessionOf,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, ServerRuntime, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { checkMachine, machineAnswer } from "@earendil-works/pi-roam/v1/server/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { publish } from "./captain.ts";
import { type CrewId, CrewKind, type Member, type Outcome } from "./contract.ts";
import { onSession } from "./control.ts";
import { crewMember, sessionsIn } from "./members.ts";
import { CAPTAINS } from "./plugin.ts";
import { type CaptainRow, CaptainStore } from "./store.ts";

/** How far back `answers` looks: enough entries to hold the newest answer of a run full of tool calls. */
const ANSWER_ENTRIES = 40;

/** Serves the crew kind on `host`. */
export function serveCrew(host: FacetHost<PiRoamPrincipal>): void {
	// The crew sessions their captain stopped, until that stop is reported: it needs no telling of its own act. Lost in
	// a restart, the captain hears of one stop it made.
	const stoppedByCaptain = new Set<SessionId>();
	thingServer(host, CrewKind, {
		implement: ({ thing, caller, self }) => {
			const store = self.get(CaptainStore, {});
			const runtime = self.registry(ServerRuntime);
			const things = self.get(Things, {});
			const row = self.liveQuery(store.captains.ofCrew, { crew: thing }, { first: 1 });
			const asServer = <T>(ctx: Ctx<PiRoamPrincipal>, act: (root: Ctx<PiRoamPrincipal>) => Promise<T>) =>
				runtime.value.host.root(act, ctx);
			/** Runs `act` as the server for the captain's own agent; refused for any other caller. */
			const asCaptain = <T>(
				ctx: Ctx<PiRoamPrincipal>,
				act: (captain: Led, root: Ctx<PiRoamPrincipal>) => Promise<T>,
			) =>
				asServer(ctx, async (root) => {
					const led = await ledBy(store, thing, root);
					if (caller.kind !== "agent" || caller.session !== led.session)
						throw forbidden("captains: only the captain's own agent directs its crew");
					return act(led, root);
				});
			/** As `asCaptain`, on crew session `session`. */
			const onMember = <T>(
				session: SessionId,
				ctx: Ctx<PiRoamPrincipal>,
				act: (captain: Led, root: Ctx<PiRoamPrincipal>) => Promise<T>,
			) =>
				asCaptain(ctx, async (led, root) => {
					if (crewMember(await sessionsIn(led.captain, root), led.session, session) === undefined)
						throw forbidden(`captains: session ${session} is not in your crew`);
					return act(led, root);
				});
			return {
				captain: () => self.derive([row], ([{ rows }]) => rows[0]?.session || null),
				about: () => self.derive([row], ([{ rows }]) => rows[0]?.about ?? ""),
				files: () => self.derive([row], ([{ rows }]) => rows[0]?.files ?? null),
				start: ({ name, brief, location, model }, ctx) =>
					asCaptain(ctx, async (led, root) => {
						if (location !== undefined) {
							// Only where the captain itself may work: its rights are its own chat's.
							const machine = location.kind === "folder" ? location.location.machine : location.machine;
							checkMachine(machine, caller, await machineAnswer(things, led.session, machine, caller, root));
						}
						const { workspace } = await makeWorkspace(
							things,
							SessionWorkspace,
							{
								workspace: led.captain,
								name,
								input: {
									...(location === undefined ? {} : { location }),
									...(model === undefined ? {} : { model }),
								},
								by: CAPTAINS,
							},
							root,
						);
						const session = sessionOf(workspace);
						const input = { text: brief, author: authorOf(led), requestId: "brief" };
						await onSession(runtime.value.host, session, root, (control, own) => control.send(input, own));
						return { session };
					}),
				send: ({ session, message, steer, call }, ctx) =>
					onMember(session, ctx, async (led, root) => {
						const whenBusy = steer ? "steer" : "followUp";
						const input = { text: message, author: authorOf(led), requestId: call, whenBusy } as const;
						await onSession(runtime.value.host, session, root, (control, own) => control.send(input, own));
						return null;
					}),
				answers: ({ session }, ctx) =>
					onMember(session, ctx, async (_led, root) =>
						onSession(runtime.value.host, session, root, (control, own) =>
							control.answer({ entries: ANSWER_ENTRIES }, own),
						),
					),
				stop: ({ session }, ctx) =>
					onMember(session, ctx, async (_led, root) => {
						stoppedByCaptain.add(session);
						const stopped = await onSession(runtime.value.host, session, root, (control, own) =>
							control.stop({}, own),
						);
						if (!stopped.stopped) stoppedByCaptain.delete(session);
						return stopped;
					}),
				archive: ({ session }, ctx) =>
					onMember(session, ctx, async (led, root) => {
						const place = withTicks(await root.get(Workspace, { workspace: led.captain }), "move");
						if (place === undefined) throw forbidden("captains: this session can't be archived");
						await place.archiveWorkspace({ workspace: session, archived: true }, root);
						return null;
					}),
				list: (_args, ctx) =>
					asCaptain(ctx, async (led, root) => ({
						crew: (await sessionsIn(led.captain, root)).filter(({ session }) => session !== led.session),
					})),
				describe: ({ about }, ctx) =>
					asCaptain(ctx, async (led, root) => {
						await store.setAbout({ captain: led.captain, about }, root);
						await publish(led.captain, root);
						return null;
					}),
				setFace: ({ face }, ctx) =>
					asServer(ctx, async (root) => {
						await store.setFace({ crew: thing, face }, root);
						const [now] = (await store.captains.ofCrew.page({ crew: thing }, 1, root)).items;
						if (now !== undefined) await publish(now.captain, root);
						return null;
					}),
				report: ({ run, outcome, text }, ctx) =>
					asServer(ctx, async (root) => {
						const led = await ledBy(store, thing, root);
						const from = await reporter(caller, led, root);
						if (outcome === "stopped" && stoppedByCaptain.delete(from.session)) return null;
						// Its chat archived or deleted: nobody to tell.
						if (!(await isLive(led.session, root))) return null;
						const input = {
							text: reported(outcome, text),
							author: { kind: "agent", session: from.session, name: from.name },
							requestId: `report:${run}`,
							whenBusy: "steer",
						} as const;
						await onSession(runtime.value.host, led.session, root, (control, own) => control.send(input, own));
						return null;
					}),
			};
		},
		making: async ({ thing, workspace: captain, input: { name, purpose, face = "" } }, ctx) => {
			await (await ctx.get(CaptainStore, {})).add({ captain, crew: thing, name, purpose, face }, ctx);
		},
		deleted: async (crew, ctx) => {
			await (await ctx.get(CaptainStore, {})).remove({ crew }, ctx);
		},
	});
}

/** A captain whose chat is there. */
type Led = CaptainRow & { readonly session: SessionId };

/** The captain of crew thing `crew`; refused while its chat is not made yet. */
async function ledBy(store: Reference<typeof CaptainStore>, crew: CrewId, root: Ctx<PiRoamPrincipal>): Promise<Led> {
	const [row] = (await store.captains.ofCrew.page({ crew }, 1, root)).items;
	if (row === undefined || row.session === "") throw forbidden("captains: this captain has no chat yet");
	return { ...row, session: row.session };
}

/** The crew session `caller` is the agent of; refused for anyone else, the captain's own agent too. */
async function reporter(caller: Caller, led: Led, root: Ctx<PiRoamPrincipal>): Promise<Member> {
	const member =
		caller.kind === "agent"
			? crewMember(await sessionsIn(led.captain, root), led.session, caller.session)
			: undefined;
	if (member === undefined) throw forbidden("captains: only a crew session reports to its captain");
	return member;
}

/** Whether session `session` is neither archived nor removed. */
async function isLive(session: SessionId, root: Ctx<PiRoamPrincipal>): Promise<boolean> {
	const [found] = await (await root.get(Things, {})).archivedOf({ workspaces: [session] }, root);
	return found !== undefined && !found.archived;
}

/** Who the captain's messages to its crew are by. */
const authorOf = (led: Led) => ({ kind: "agent", session: led.session, name: led.name }) as const;

/** A report as the captain reads it. */
function reported(outcome: Outcome, text: string): string {
	return outcome === "answered" ? text : `[This crew session's run ${outcome}] ${text}`;
}
