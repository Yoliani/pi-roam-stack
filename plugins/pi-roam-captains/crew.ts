// The crew thing on the server: the captain directs its crew through it, a crew session reports through it. Each call
// is the calling session's agent's (`caller`, from the principal, never input); it is decided here, then done as the
// server through the sessions plugin's `SessionControl`, which starts the other session's worker if it is down.

import {
	BACKGROUND_CONTEXT,
	type Caller,
	type Ctx,
	constant,
	epochNow,
	type FacetHost,
	forbidden,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { checkMachine, machineAnswer } from "@earendil-works/pi-roam/v1/server/environments";
import { publish, renewChat } from "./captain.ts";
import { type CrewId, CrewKind, DEFAULT_LIMIT, type Member, type Outcome, type Role } from "./contract.ts";
import { onSession } from "./control.ts";
import { HeldReports } from "./held.ts";
import { crewOf, nameOf, sessionsIn } from "./members.ts";
import { archive, authorOf, type Led, startsInTurn } from "./starts.ts";
import { CaptainStore } from "./store.ts";

/** How far back `answers` looks: enough entries to hold the newest answer of a run full of tool calls. */
const ANSWER_ENTRIES = 40;

/** Serves the crew kind on `host`. */
export function serveCrew(host: FacetHost<PiRoamPrincipal>): void {
	// The crew sessions their captain stopped, until that stop is reported: it needs no telling of its own act. Lost in
	// a restart, the captain hears of one stop it made.
	const stoppedByCaptain = new Set<SessionId>();
	const startMember = startsInTurn();
	/** The new chats being made: a second press waits for the first one's. */
	const renewing = new Map<CrewId, Promise<void>>();
	thingServer(host, CrewKind, {
		// Sessions still on an older version's code while an update is applied go on directing and reporting.
		accepts: { 1: BEFORE_ROLES, 2: BEFORE_ROLES, 3: {} },
		implement: ({ thing, caller, self }) => {
			const store = self.get(CaptainStore, {});
			const runtime = self.registry(ServerRuntime);
			const things = self.get(Things, {});
			const row = self.liveQuery(store.captains.ofCrew, { crew: thing }, { first: 1 });
			const asServer = <T>(ctx: Ctx<PiRoamPrincipal>, act: (root: Ctx<PiRoamPrincipal>) => Promise<T>) =>
				runtime.value.host.root(act, ctx);
			const own =
				caller.kind === "agent"
					? self.liveQuery(store.started.ofSession, { session: caller.session }, { first: 1 })
					: constant({ rows: [], more: false });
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
					if (memberOf(await crewOf(led, root), session) === undefined)
						throw forbidden(`captains: session ${session} is not in your crew`);
					return act(led, root);
				});
			return {
				captain: () => self.derive([row], ([{ rows }]) => rows[0]?.session || null),
				about: () => self.derive([row], ([{ rows }]) => rows[0]?.about ?? ""),
				files: () => self.derive([row], ([{ rows }]) => rows[0]?.files ?? null),
				limit: () => self.derive([row], ([{ rows }]) => rows[0]?.crewLimit ?? DEFAULT_LIMIT),
				role: () => self.derive([own], ([{ rows }]) => (rows[0]?.crew === thing && rows[0].role) || null),
				start: ({ location, ...asked }, ctx) =>
					asCaptain(ctx, async (led, root) => {
						if (location !== undefined) {
							// Only where the captain itself may work: its rights are its own chat's.
							const machine = location.kind === "folder" ? location.location.machine : location.machine;
							checkMachine(machine, caller, await machineAnswer(things, led.session, machine, caller, root));
						}
						const start = location === undefined ? asked : { ...asked, location };
						return { session: await startMember(runtime.value.host, led, start, root) };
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
						await archive(led.captain, session, root);
						return null;
					}),
				list: (_args, ctx) =>
					asCaptain(ctx, async (led, root) => ({
						limit: led.crewLimit,
						crew: await crewOf(led, root),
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
				setLimit: ({ limit }, ctx) => asServer(ctx, (root) => store.setLimit({ crew: thing, limit }, root)),
				newChat: async () => {
					// In the server's own context: a page closed meanwhile must not leave a chat no captain has.
					const renewed =
						renewing.get(thing) ??
						runtime.value.host
							.root(async (root) => {
								const [now] = (await store.captains.ofCrew.page({ crew: thing }, 1, root)).items;
								if (now === undefined) return;
								await renewChat(now.captain, root);
								await (await root.get(HeldReports, {})).look({ captain: now.captain }, root);
							}, BACKGROUND_CONTEXT)
							.finally(() => renewing.delete(thing));
					renewing.set(thing, renewed);
					await renewed;
					return null;
				},
				report: ({ run, outcome, text }, ctx) =>
					asServer(ctx, async (root) => {
						const led = await ledBy(store, thing, root);
						const from = await reporter(caller, led, root);
						if (outcome === "stopped" && stoppedByCaptain.delete(from.session)) return null;
						const { captain } = led;
						const { session, name } = from;
						const words = reported(outcome, text, from.role);
						// Kept while its chat is away, and behind those kept before it that are still on their way.
						const there = (await sessionsIn(captain, root)).some((each) => each.session === led.session);
						if (!there || (await store.firstHeld({ captain }, root)) !== null) {
							await store.hold({ captain, session, run, name, text: words, heldAt: epochNow() }, root);
							await (await root.get(HeldReports, {})).look({ captain }, root);
							return null;
						}
						const input = {
							text: words,
							author: { kind: "agent", session, name },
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

/** What holders built before the crew limit and the roles get. */
const BEFORE_ROLES = {
	methods: {
		start: { args: <T>(args: T): T => args },
		list: {
			result: ({ crew }: { readonly crew: readonly Member[] }) => ({
				crew: crew.map(({ role: _role, ...member }) => member),
			}),
		},
	},
};

const memberOf = (crew: readonly Member[], session: SessionId) => crew.find((member) => member.session === session);

/** The captain of crew thing `crew`; refused while its chat is not made yet. */
async function ledBy(store: Reference<typeof CaptainStore>, crew: CrewId, root: Ctx<PiRoamPrincipal>): Promise<Led> {
	const [row] = (await store.captains.ofCrew.page({ crew }, 1, root)).items;
	if (row === undefined || row.session === "") throw forbidden("captains: this captain has no chat yet");
	return { ...row, session: row.session, name: await nameOf(row.captain, root) };
}

/** The crew session `caller` is the agent of; refused for anyone else, the captain's own agent too. */
async function reporter(caller: Caller, led: Led, root: Ctx<PiRoamPrincipal>): Promise<Member> {
	const member = caller.kind === "agent" ? memberOf(await crewOf(led, root), caller.session) : undefined;
	if (member === undefined) throw forbidden("captains: only a crew session reports to its captain");
	return member;
}

/** A report as the captain reads it, naming the session's role when it has one. */
function reported(outcome: Outcome, text: string, role: Role | undefined): string {
	if (outcome !== "answered") return `[This ${role ?? "crew session"}'s run ${outcome}] ${text}`;
	return role === undefined ? text : `[This ${role}'s report]\n${text}`;
}
