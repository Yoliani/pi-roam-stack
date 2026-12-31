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
	invalid,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	reportError,
	type SessionId,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { People, ServerRuntime, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { checkMachine, machineAnswer } from "@earendil-works/pi-roam/v1/server/environments";
import { accessNow, endAll, give, settle } from "./access.ts";
import { boardFor, boardState, handUnread, newsFor, post } from "./board-server.ts";
import { publish, renewChat } from "./captain.ts";
import {
	type CrewId,
	CrewKind,
	DEFAULT_LIMIT,
	type GoalTerms,
	type Member,
	type Outcome,
	type Role,
} from "./contract.ts";
import { onSession, withSession } from "./control.ts";
import { decide, lookUp } from "./decisions.ts";
import { FollowedSessions, follow, followedBy, follows, track } from "./follow.ts";
import { wrongIn } from "./goals.ts";
import { HeldReports, tell } from "./held.ts";
import { crewOf, nameOf, sessionsIn, statesOf } from "./members.ts";
import { messages } from "./messages.ts";
import { CAPTAINS } from "./plugin.ts";
import { withoutHead } from "./proof.ts";
import { checksSeen, keepProof, LINES_MAX, proofNow } from "./proof-server.ts";
import { isQuiet, REST_LEAST } from "./quiet.ts";
import { hasRule, isDirected, learn, unlearn } from "./rules.ts";
import { archive, authorOf, type Led, startsInTurn } from "./starts.ts";
import { CaptainStore, GOALS_SHOWN, STEPS_SHOWN } from "./store.ts";
import { leftOpen, readsByTag, replyTo, wasTagged } from "./tagging.ts";
import { agentsMayRead, transcriptOf } from "./transcript.ts";
import { CaptainChat } from "./turns.ts";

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
		accepts: {
			1: BEFORE_ROLES,
			2: { methods: { ...BEFORE_ROLES.methods, ...BEFORE_LIBRARY.methods } },
			3: { methods: { ...BEFORE_LIBRARY.methods, ...BEFORE_FOLLOWED.methods } },
			4: { methods: { ...BEFORE_LIBRARY.methods, ...BEFORE_FOLLOWED.methods } },
			5: { methods: { ...BEFORE_LIBRARY.methods, ...BEFORE_FOLLOWED.methods } },
			6: {},
			7: {},
			8: {},
			9: {},
			10: {},
			11: {},
		},
		implement: ({ thing, caller, self }) => {
			const store = self.get(CaptainStore, {});
			const runtime = self.registry(ServerRuntime);
			const things = self.get(Things, {});
			const row = self.liveQuery(store.captains.ofCrew, { crew: thing }, { first: 1 });
			const goals = self.liveQuery(store.goals.ofCrew, { crew: thing }, { first: GOALS_SHOWN });
			const steps = self.liveQuery(store.steps.ofCrew, { crew: thing }, { first: STEPS_SHOWN });
			const checked = self.liveQuery(store.proofs.ofCrew, { crew: thing }, { first: LINES_MAX });
			const access = self.liveQuery(store.access.standing, { crew: thing }, { first: 1 });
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
			/** As `asCaptain`, for what directs or tells somebody something: refused in its quiet turn. */
			const asActing: typeof asCaptain = (ctx, act) =>
				asCaptain(ctx, (led, root) => {
					if (led.resting)
						throw forbidden(
							"captains: this is your quiet turn, in which you start, message and change nothing of your crew. Note " +
								"it in your Plan for when you are needed.",
						);
					return act(led, root);
				});
			/**
			 * Runs `act` for a person, then shows what it changed and tells the captain. No agent holds the tick that gives
			 * these methods; one that did would still be refused here.
			 */
			const asPerson = (ctx: Ctx<PiRoamPrincipal>, act: (root: Ctx<PiRoamPrincipal>) => Promise<unknown>) =>
				asServer(ctx, async (root) => {
					if (caller.kind !== "person") throw forbidden("captains: only a person decides about a goal");
					await act(root);
					const [now] = (await store.captains.ofCrew.page({ crew: thing }, 1, root)).items;
					if (now === undefined) return null;
					await publish(now.captain, root);
					await (await root.get(HeldReports, {})).look({ captain: now.captain }, root);
					return null;
				});
			/** Runs `act` as the server for person who calls; no agent gives, changes or sees a captain's access. */
			const asGiver = <T>(
				ctx: Ctx<PiRoamPrincipal>,
				act: (captain: Led, person: PersonId, root: Ctx<PiRoamPrincipal>) => Promise<T>,
			) =>
				asServer(ctx, async (root) => {
					if (caller.kind !== "person")
						throw forbidden("captains: only a person gives a captain access outside its place", {
							message: messages.message("accessPeopleOnly"),
						});
					return act(await ledBy(store, thing, root), caller.person, root);
				});
			/** As `asActing`, on crew session `session`. */
			const onMember = <T>(
				session: SessionId,
				ctx: Ctx<PiRoamPrincipal>,
				act: (captain: Led, root: Ctx<PiRoamPrincipal>) => Promise<T>,
			) =>
				asActing(ctx, async (led, root) => {
					if (memberOf(await crewOf(led, root), session) === undefined)
						throw forbidden(
							`captains: session ${session} is not in your crew. A session in a person's project is theirs: message it ` +
								"with pi__agent_to_agent__messages__send.",
						);
					return act(led, root);
				});
			/** As `asCaptain`, reading session `session`: one of its crew, one it follows, one its agent has a role in, or one it is tagged in. */
			const onReadable = <T>(
				session: SessionId,
				ctx: Ctx<PiRoamPrincipal>,
				act: (root: Ctx<PiRoamPrincipal>) => Promise<T>,
			) =>
				asCaptain(ctx, async (led, root) => {
					const mayRead = async () =>
						memberOf(await crewOf(led, root), session) !== undefined ||
						(await follows(led.crew, session, root)) ||
						(await agentsMayRead(led.session, session, root)) ||
						(await readsByTag(led, session, root));
					if (!(await mayRead())) throw notReadable(session);
					const read = await act(root);
					// Its worker may have taken a while to start: what was read is given only if it still may be.
					if (!(await mayRead())) throw notReadable(session);
					return read;
				});
			return {
				captain: () => self.derive([row], ([{ rows }]) => rows[0]?.session || null),
				about: () => self.derive([row], ([{ rows }]) => rows[0]?.about ?? ""),
				files: () => self.derive([row], ([{ rows }]) => rows[0]?.files ?? null),
				decisions: () => self.derive([row], ([{ rows }]) => rows[0]?.decisions || null),
				restAfter: () => self.derive([row], ([{ rows }]) => rows[0]?.restAfter ?? 0),
				resting: () => self.derive([row], ([{ rows }]) => rows[0]?.resting ?? false),
				mayRest: (_args, ctx) =>
					asCaptain(ctx, async (led, root) => ({
						after: led.restAfter,
						quiet: led.restAfter > 0 && (await isQuiet(runtime.value.host, led, root)),
					})),
				rest: ({ on }, ctx) => asCaptain(ctx, (_led, root) => store.setResting({ crew: thing, on }, root)),
				setRest: ({ after }, ctx) =>
					asServer(ctx, (root) => {
						if (caller.kind === "agent") throw forbidden("captains: only a person changes when it starts fresh");
						if (after > 0 && after < REST_LEAST)
							throw invalid(
								"args",
								"captains: a captain is quiet for half an hour at least before it starts fresh",
							);
						return store.setRest({ crew: thing, after }, root);
					}),
				limit: () => self.derive([row], ([{ rows }]) => rows[0]?.crewLimit ?? DEFAULT_LIMIT),
				role: () => self.derive([own], ([{ rows }]) => (rows[0]?.crew === thing && rows[0].role) || null),
				boardNow: () =>
					self.derive([row, own], ([{ rows }, mine]) =>
						boardState(rows[0], mine.rows[0]?.crew === thing && mine.rows[0].role === "verifier"),
					),
				board: (asked, ctx) =>
					asServer(ctx, async (root) => boardFor(store, await ledBy(store, thing, root), caller, asked, root)),
				post: (asked, ctx) =>
					asServer(ctx, async (root) => {
						const led = await ledBy(store, thing, root);
						return post(store, led, await reporter(caller, led, root), asked, root);
					}),
				news: (got, ctx) =>
					asServer(ctx, async (root) => {
						const led = await ledBy(store, thing, root);
						return newsFor(store, led, await reporter(caller, led, root), got, root);
					}),
				got: ({ apart, ...got }, ctx) =>
					asServer(ctx, async (root) => {
						const { session } = await reporter(caller, await ledBy(store, thing, root), root);
						return store.gotBoard({ crew: thing, session, got, apart }, root);
					}),
				setBoard: ({ cap }, ctx) =>
					asServer(ctx, (root) => {
						if (caller.kind === "agent") throw forbidden("captains: only a person changes the crew's board");
						return store.setBoard({ crew: thing, cap }, root);
					}),
				guarded: () => self.derive([access], ([{ rows }]) => rows.length > 0),
				goals: () => self.derive([goals], ([{ rows }]) => rows),
				steps: () => self.derive([steps], ([{ rows }]) => rows),
				spent: () =>
					self.derive([row], ([{ rows }]) => ({
						dollars: (rows[0]?.spent ?? 0) / 1_000_000,
						unpriced: rows[0]?.unpriced ?? false,
					})),
				propose: ({ terms, call }, ctx) =>
					asActing(ctx, async ({ captain, crew }, root) => {
						checkTerms(terms);
						const goal = await store.propose({ crew, terms, call, at: epochNow() }, root);
						await publish(captain, root);
						return { goal };
					}),
				progress: (said, ctx) =>
					asActing(ctx, async ({ crew }, root) => {
						await store.progress({ ...said, crew, at: epochNow() }, root);
						return null;
					}),
				tellSpent: ({ dollars, unpriced }, ctx) =>
					asServer(ctx, async (root) => {
						const { session } = await reporter(caller, await ledBy(store, thing, root), root);
						await store.addSpent({ crew: thing, session, dollars, unpriced }, root);
						return null;
					}),
				agree: ({ terms, ...seen }, ctx) =>
					asPerson(ctx, (root) => {
						checkTerms(terms);
						return store.agree({ ...seen, terms, crew: thing, at: epochNow() }, root);
					}),
				settle: (seen, ctx) =>
					asPerson(ctx, (root) => store.settle({ ...seen, crew: thing, at: epochNow() }, root)),
				start: ({ location, ...asked }, ctx) =>
					asActing(ctx, async (led, root) => {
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
				transcript: (asked, ctx) =>
					onReadable(asked.session, ctx, (root) => transcriptOf(runtime.value.host, asked, root)),
				checked: () => self.derive([checked], ([{ rows }]) => rows.reduce((sum, { entry }) => sum + entry + 1, 0)),
				checks: (_args, ctx) => asServer(ctx, (root) => checksSeen(store, thing, caller, root)),
				proof: ({ session }, ctx) =>
					onReadable(session, ctx, async (root) => {
						const found = await proofNow(runtime.value.host, session, root);
						const led = await ledBy(store, thing, root);
						if (memberOf(await crewOf(led, root), session) !== undefined)
							await keepProof(store, thing, session, found.proof, root);
						return found;
					}),
				answers: ({ session }, ctx) =>
					onReadable(session, ctx, async (root) =>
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
						followed: await followedBy(thing, (sessions) => statesOf(sessions, root), root),
					})),
				describe: ({ about }, ctx) =>
					asActing(ctx, async (led, root) => {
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
				setAbout: ({ about }, ctx) =>
					asServer(ctx, async (root) => {
						const [now] = (await store.captains.ofCrew.page({ crew: thing }, 1, root)).items;
						if (now === undefined) return null;
						await store.setAbout({ captain: now.captain, about }, root);
						await publish(now.captain, root);
						return null;
					}),
				setLimit: ({ limit }, ctx) =>
					asServer(ctx, (root) => {
						if (caller.kind === "agent") throw forbidden("captains: only a person changes the crew limit");
						return store.setLimit({ crew: thing, limit }, root);
					}),
				startCrew: ({ location, ...asked }, ctx) =>
					asServer(ctx, async (root) => {
						if (caller.kind !== "person")
							throw forbidden("captains: only a person starts a session it was asked for");
						const led = await ledBy(store, thing, root);
						if (location !== undefined) {
							// Where both may work: the person who starts it, and the captain that directs it.
							const machine = location.kind === "folder" ? location.location.machine : location.machine;
							for (const each of [caller, { kind: "agent", session: led.session } as const])
								checkMachine(machine, each, await machineAnswer(things, led.session, machine, each, root));
						}
						const start = location === undefined ? asked : { ...asked, location };
						return { session: await startMember(runtime.value.host, led, start, root) };
					}),
				follow: ({ session, brief }, ctx) =>
					asServer(ctx, async (root) => {
						if (caller.kind !== "person")
							throw forbidden("captains: only a person lets a captain follow a session");
						const led = await ledBy(store, thing, root);
						const asked = { session, brief, person: caller.person, at: epochNow() };
						await follow(runtime.value.host, led, asked, root);
						await (await root.get(FollowedSessions, {})).look({}, root);
						return null;
					}),
				track: ({ session, fresh }, ctx) =>
					asActing(ctx, async (led, root) => {
						await track(led, { session, fresh, at: epochNow() }, root);
						await (await root.get(FollowedSessions, {})).look({}, root);
						return null;
					}),
				decide: ({ what, why = "", chat, tag }, ctx) => {
					const at = (session: SessionId, captain: Led, root: Ctx<PiRoamPrincipal>) =>
						decide(runtime.value, captain.captain, { what, why, chat: session, by: CAPTAINS }, root);
					return asCaptain(ctx, async (led, root) => {
						// A chat's name goes in too: only of one it was let in on.
						if (chat !== undefined && chat !== led.session && !(await wasTagged(led, chat, tag, root)))
							await onReadable(chat, ctx, (root) => at(chat, led, root));
						else await at(chat ?? led.session, led, root);
						return null;
					});
				},
				learn: (asked, ctx) => asActing(ctx, (led, root) => learn(runtime.value.host, led, asked, root)),
				directed: ({ people }, ctx) => asCaptain(ctx, (led, root) => isDirected(led, people, root)),
				hasRule: (asked, ctx) =>
					asServer(ctx, async (root) => hasRule(await ledBy(store, thing, root), asked, root)),
				unlearn: (asked, ctx) =>
					asServer(ctx, async (root) => {
						if (caller.kind !== "person") throw forbidden("captains: only a person takes back a rule");
						const led = await ledBy(store, thing, root);
						if (!(await unlearn(led, asked, root))) return false;
						// Away, it reads its Rules when it is back.
						if (!(await sessionsIn(led.captain, root)).some(({ session }) => session === led.session))
							return true;
						const who = (await (await root.get(People, {})).named({ person: caller.person }, root))?.name ?? "";
						const news = { ...asked, who, request: `rule-back:${uuidv7()}` };
						await withSession(runtime.value.host, CaptainChat, { session: led.session }, root, (chat, own) =>
							chat.tookBack(news, own),
						);
						return true;
					}),
				lookUp: ({ about }, ctx) => asCaptain(ctx, (led, root) => lookUp(led.captain, about, CAPTAINS, root)),
				reply: (said, ctx) =>
					asActing(ctx, async (led, root) => {
						await replyTo(runtime.value.host, led, said, root);
						return null;
					}),
				tagsLeft: (_args, ctx) =>
					asCaptain(ctx, async (led, root) => {
						await leftOpen(runtime.value.host, led, root);
						return null;
					}),
				standing: (_args, ctx) => asCaptain(ctx, async (led, root) => ({ why: await settle(led.captain, root) })),
				access: (_args, ctx) => asGiver(ctx, (led, person, root) => accessNow(led, person, root)),
				giveAccess: ({ wish }, ctx) =>
					asGiver(ctx, async (led, person) => {
						const { host } = runtime.value;
						const { principal } = ctx;
						// In the server's own time: a tab closed meanwhile must not leave a role half given.
						await host.root(
							(root) =>
								give(led, wish, person, (act) => host.root(act, BACKGROUND_CONTEXT, { principal }), root),
							BACKGROUND_CONTEXT,
						);
						return null;
					}),
				endAccess: (_args, ctx) =>
					asGiver(ctx, async (led, _person, root) => {
						await store.dropWish({ crew: thing }, root);
						await endAll(led.captain, "taken", root);
						return null;
					}),
				unfollow: ({ session }, ctx) =>
					asServer(ctx, async (root) => {
						await store.unfollow({ session, crew: thing, told: false }, root);
						return null;
					}),
				followed: (_args, ctx) =>
					asServer(ctx, async (root) => {
						const alone = async (sessions: readonly SessionId[]) => sessions.map((session) => ({ session }));
						return { sessions: (await followedBy(thing, alone, root)).map(({ session }) => session) };
					}),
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
						const { captain } = led;
						const { session, name } = from;
						if (outcome === "stopped" && stoppedByCaptain.delete(session)) {
							// Remembered, so a delivery tried again says nothing either.
							await store.skip({ session, run }, root);
							return null;
						}
						await handUnread(store, led, session, root).catch((error) =>
							// A report never waits for the board.
							reportError("captains: a question nobody got was not handed to the captain", error, root),
						);
						// Stored before anything else: from here on it is delivered once, and in its turn.
						const words = reported(outcome, withoutHead(text), from.role);
						await tell({ captain, session, run, name, text: words, words: text, outcome }, root);
						return null;
					}),
			};
		},
		making: async ({ thing, workspace: captain, input: { name, purpose, face = "", wish } }, ctx) => {
			const store = await ctx.get(CaptainStore, {});
			await store.add({ captain, crew: thing, name, purpose, face }, ctx);
			if (wish !== undefined) await store.wish({ crew: thing, ...wish, at: epochNow() }, ctx);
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

/** What holders built before the library's faces send: every face they know still is one. */
const BEFORE_LIBRARY = { methods: { setFace: { args: <T>(args: T): T => args } } };

/** What holders built before the sessions followed get: the list without them. */
const BEFORE_FOLLOWED = {
	methods: {
		list: { result: <T extends { readonly followed: unknown }>({ followed: _followed, ...before }: T) => before },
	},
};

/** The refusal of a session the captain may not read: the same whether there is none or it has no role there. */
const notReadable = (session: SessionId) =>
	forbidden(
		`captains: you can't read session ${session}: it is not in your crew, and you have no role there. A person can move ` +
			"it into your crew, or give your session's agents Viewer there under Share, which makes this chat Private. " +
			"Its newest answer may be open to you with pi__agent_to_agent__messages__answer.",
	);

/** Refuses terms that contradict themselves. */
function checkTerms(terms: GoalTerms): void {
	const wrong = wrongIn(terms);
	if (wrong !== undefined) throw invalid("args", `captains: ${wrong}`);
}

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
