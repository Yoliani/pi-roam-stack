// The sessions a person started in a project for a captain: ordinary sessions of theirs, outside the captain's place.
// The captain hears how each of their runs ends and may read them, on the word of the person who started them: it is
// stored with their name, holds only while they are Admin of that session, and they take it back in the captain's
// settings. So a captain never reads more than that person could show it, and gets no role of its own there. Whatever
// shows or tells anything of such a session asks for that word at that moment (`follows`, `followedBy`): what is stored
// alone says nothing. A session moved into the captain's place is its crew, no longer followed.
//
// Such a session's worker knows nothing of the captain. What it does is read from its row's facts, which Pi keeps for
// every list, a look every few seconds: a look also finds a session again that was archived meanwhile, or this Pi's
// restart, where a hold of it would have ended.

import {
	BACKGROUND_CONTEXT,
	type Context,
	type Ctx,
	callerKeyOf,
	contribute,
	type EpochMs,
	type FacetHost,
	forbidden,
	isChordError,
	method,
	NO_TIME,
	obj,
	type PersonId,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
	until,
	untilAborted,
	Workspace,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { Gives, People, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import type { SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import type { CrewId } from "./contract.ts";
import { onSession } from "./control.ts";
import { pause, tell } from "./held.ts";
import { nameOf, sessionsIn } from "./members.ts";
import { messages } from "./messages.ts";
import { captainsPlugin } from "./plugin.ts";
import { withoutHead } from "./proof.ts";
import { archiveSoon, type Led } from "./starts.ts";
import { CaptainStore, type FollowedRow, type HeldRow } from "./store.ts";
import { agentsMayRead, newestAnswer, summaryOf } from "./transcript.ts";

type Root = Ctx<PiRoamPrincipal>;

/** How long between two looks at the sessions followed, in ms. */
const EVERY = 2_000;

/** How long a session rests after a look at it failed, in ms. */
const REST = 60_000;

/** The longest report told; the captain reads the rest in the session. */
const TEXT_MAX = 20_000;

/** Whether person `person` has `tick` at `workspace` now; nobody has any at one that is archived. */
async function mayAt(person: PersonId, workspace: WorkspaceId, tick: "share" | "move", root: Root): Promise<boolean> {
	const things = await root.get(Things, {});
	const key = callerKeyOf({ kind: "person", person });
	const answer = await things.answerOf({ workspace, thing: workspace, callerKey: key }, root);
	return answer?.ticks.includes(tick) === true;
}

/** Whether person `person` may let others into session `session` now: Share there, which is Admin's. */
const mayShare = (person: PersonId, session: SessionId, root: Root) => mayAt(person, session, "share", root);

type Followed = Pick<FollowedRow, "session" | "crew" | "captain" | "person">;

/** Whether what is stored in `row` holds now: whoever gave their word may still give it, and it is no crew session. */
async function holds({ session, captain, person }: Followed, root: Root): Promise<boolean> {
	return (await approves({ session, captain, person }, root)) && !(await isIn(captain, session, root));
}

/** Whether the word in a row stands: its person's, or for `""` the role the captain's own agent has there. */
async function approves({ session, captain, person }: Omit<Followed, "crew">, root: Root): Promise<boolean> {
	if (person !== "") return mayShare(person, session, root);
	const led = await (await root.get(CaptainStore, {})).of({ captain }, root);
	return led !== null && led.session !== "" && agentsMayRead(led.session, session, root);
}

/**
 * Has captain `led` follow session `session` by the role its own agent has there: from its first run with `fresh`, else
 * from now on. One it follows by a person's word stays so.
 */
export async function track(
	led: Led,
	{ session, fresh, at }: { readonly session: SessionId; readonly fresh: boolean; readonly at: EpochMs },
	root: Root,
): Promise<void> {
	if ((await isIn(led.captain, session, root)) || !(await agentsMayRead(led.session, session, root)))
		throw forbidden(`captains: you can't follow session ${session}: you have no role there, or it is in your place`);
	const store = await root.get(CaptainStore, {});
	const before = await store.followedRow({ session }, root);
	if (before?.crew === led.crew && (await holds(before, root))) return;
	const summary = await summaryOf(session, root);
	const answeredAt = fresh ? NO_TIME : (summary?.answeredAt ?? NO_TIME);
	const row = { session, crew: led.crew, captain: led.captain, person: "" as const, at };
	await store.follow({ ...row, answeredAt, endedAt: fresh ? NO_TIME : at }, root);
}

/** Whether session `session` is right in captain `captain`'s place: its crew, or its own chat. */
const isIn = async (captain: WorkspaceId, session: SessionId, root: Root) =>
	(await sessionsIn(captain, root)).some((each) => each.session === session);

/** Whether the captain of crew `crew` follows session `session` now. */
export async function follows(crew: CrewId, session: SessionId, root: Root): Promise<boolean> {
	const row = await (await root.get(CaptainStore, {})).followedRow({ session }, root);
	return row !== null && row.crew === crew && (await holds(row, root));
}

/** The sessions the captain of crew `crew` follows now, the newest first, with what `look` says of them. */
export async function followedBy<T extends { readonly session: SessionId }>(
	crew: CrewId,
	look: (sessions: readonly SessionId[]) => Promise<readonly T[]>,
	root: Root,
): Promise<T[]> {
	const rows = await (await root.get(CaptainStore, {})).followedOf({ crew }, root);
	const found = await look(rows.map(({ session }) => session));
	// Asked after the look: what it saw is shown only if the word still holds then.
	const held = await Promise.all(rows.map((row) => holds(row, root)));
	return rows.flatMap(({ session }, index) => (held[index] ? found.filter((each) => each.session === session) : []));
}

/** Whether report `row`, kept for a captain, may go to it now. */
export async function mayTell({ from, captain, session }: HeldRow, root: Root): Promise<boolean> {
	if (from !== "project" || (await isIn(captain, session, root))) return true;
	const led = await (await root.get(CaptainStore, {})).of({ captain }, root);
	return led !== null && (await follows(led.crew, session, root));
}

/**
 * Has captain `led` follow session `session` by `person`'s word; the newest word given is the one that counts. With
 * `brief`, they just made the session: it gets that as their first message, which they read and pressed the button to
 * send. Without, or where it has begun already, the captain hears of its runs from now on. Safe to repeat.
 *
 * It is followed only once it has its first message. Where that fails, the session is taken back.
 */
export async function follow(
	host: ServerRuntime["host"],
	led: Led,
	{ session, person, brief, at }: { session: SessionId; person: PersonId; brief: string | undefined; at: EpochMs },
	root: Root,
): Promise<void> {
	if (!(await mayShare(person, session, root)))
		throw forbidden("captains: only an Admin of a session lets a captain follow it", {
			message: messages.message("followNeedsAdmin"),
		});
	if (await isIn(led.captain, session, root))
		throw forbidden("captains: this session is in the captain's own place: it hears of it already", {
			message: messages.message("followInCrew"),
		});
	const store = await root.get(CaptainStore, {});
	const row = { session, crew: led.crew, captain: led.captain, person, at };
	const before = await store.followedRow({ session }, root);
	const known = before?.crew === led.crew;
	// A word that holds no more ends what was followed by it: this one starts anew, from now.
	if (known && !(await holds(before, root))) await store.unfollow({ session, crew: led.crew, told: false }, root);
	const summary = await summaryOf(session, root);
	const begun = summary !== undefined && (summary.run !== "idle" || summary.answeredAt > NO_TIME);
	if (brief === undefined || known || begun) {
		await store.follow({ ...row, answeredAt: summary?.answeredAt ?? NO_TIME, endedAt: at }, root);
		return;
	}
	const name = (await (await root.get(People, {})).named({ person }, root))?.name ?? "";
	const author = { kind: "person", person, name } as const;
	try {
		await onSession(host, session, root, (control, own) =>
			control.send({ text: brief, author, requestId: "brief" }, own),
		);
	} catch (error) {
		await takeBack(host, session, person);
		throw error;
	}
	await store.follow({ ...row, answeredAt: NO_TIME, endedAt: NO_TIME }, root);
}

/**
 * Archives session `session`, which `person` made and which never began, where they may do that themselves. In the
 * server's own context: the page that asked may be gone, and nobody else would know of the session.
 */
async function takeBack(host: ServerRuntime["host"], session: SessionId, person: PersonId): Promise<void> {
	const parent = await host.root(async (root) => {
		// One that has answered has begun: it stays, whatever was asked.
		if (((await summaryOf(session, root))?.answeredAt ?? NO_TIME) > NO_TIME) return null;
		const place = await root.get(Workspace, { workspace: session });
		const { parent } = await until(place.info, () => true, root);
		return parent !== null && (await mayAt(person, parent, "move", root)) ? parent : null;
	}, BACKGROUND_CONTEXT);
	if (parent !== null) await archiveSoon(host, parent, session);
}

/** Tells the captains how the runs of the sessions they follow end, for as long as the server runs. */
export const FollowedSessions = captainsPlugin.local("followed-sessions", {
	version: 1,
	params: {},
	members: {
		/** Looks from now on: a session was just added. */
		look: method(obj({})),
	},
});

/** Serves `FollowedSessions` on `host`, and holds it so it runs by itself. */
export function serveFollowed(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(FollowedSessions, (_params, self) => {
		const store = self.get(CaptainStore, {});
		const runtime = self.registry(ServerRuntime);
		let life: Context | undefined;
		let looking = false;
		let again = false;
		/** The sessions a look failed at, and when to try them again. */
		const resting = new Map<SessionId, number>();

		/** The sessions watched for the end of their approval, each with what ends the watch. */
		const guarded = new Map<SessionId, Pick<FollowedRow, "crew" | "person"> & { stop(): void }>();

		/**
		 * Ends following the session of `row` as soon as its approver is no Admin there or it is in the captain's place,
		 * also when that lasts less than the time between two looks. One archived is not over: its watch ends with it, and
		 * the next look at it, once it is back, watches it again.
		 */
		const guard = (row: FollowedRow, context: Context) => {
			const { session, captain, crew, person } = row;
			const now = guarded.get(session);
			if (now?.person === person && now.crew === crew) return;
			now?.stop();
			const scope = withCancel(context);
			const entry = { crew, person, stop: () => scope.cancel() };
			guarded.set(session, entry);
			const watching = runtime.value.host.root(async (root) => {
				const chat = person === "" ? (await store.of({ captain }, root))?.session || undefined : undefined;
				if (person === "" && chat === undefined) return;
				const key = callerKeyOf(
					person === "" ? { kind: "agent", session: chat! } : { kind: "person", person: person },
				);
				const gives = await root.get(Gives, { workspace: session, callerKey: key });
				const place = await root.get(Workspace, { workspace: session });
				const over = Promise.withResolvers<void>();
				const end = async (told: boolean) => {
					const live = (await summaryOf(session, root)) !== undefined;
					if (live) await store.unfollow({ session, crew, told, person }, root);
					over.resolve();
				};
				const answers = await gives.answers.watch(root);
				const mayStill = () =>
					person === ""
						? answers.value[session] !== undefined
						: answers.value[session]?.ticks.includes("share") === true;
				const info = await place.info.watch(root);
				const joined = () => info.value.parent === captain;
				answers.start(async (call) => {
					if (call.kind !== "value" || !mayStill()) await end(false);
				});
				info.start(async (call) => {
					if (call.kind !== "value") over.resolve();
					// What it answered just before it joined is told first, if it stays.
					else if (joined()) await lookNow(row, root, true).then(over.resolve, over.reject);
				});
				if (!mayStill()) await end(false);
				await Promise.race([over.promise, untilAborted(root)]);
			}, scope.context);
			void watching
				.catch((error) => {
					// Archived or gone while it was reached: the next look decides.
					if (scope.context.abortSignal?.aborted !== true && !isChordError(error, "forbidden"))
						reportError(`captains: session ${session} could not be watched`, error, context);
				})
				.finally(() => {
					scope.cancel();
					if (guarded.get(session) === entry) guarded.delete(session);
				});
		};

		const lookNow = async (row: FollowedRow, root: Root, joined: boolean) => {
			const [now] = await (await root.get(Things, {})).factsOf({ rows: [row.session] }, root);
			// Cast: Pi checks a session's summary against its kind's.
			if (now?.summary != null) await lookAt(row, now.summary as SessionSummary, now.touchedAt, root, joined);
		};

		/** Tells what is new in the session of `row`, if a run of it ended since it was told last. */
		const lookAt = async (
			row: FollowedRow,
			summary: SessionSummary,
			touchedAt: EpochMs,
			root: Root,
			wasIn = false,
		) => {
			const { session, captain, crew, person } = row;
			if (!(await approves(row, root))) {
				// Archived just now, it is nobody's to read, and still followed once it is back.
				if ((await summaryOf(session, root)) !== undefined)
					await store.unfollow({ session, crew, told: false, person }, root);
				return;
			}
			const joined = wasIn || (await isIn(captain, session, root));
			const answered = summary.answeredAt > row.answeredAt;
			// One that joined the crew tells of its runs itself; an answer from just before is told here, by the same run.
			const broke = !joined && (summary.run === "failed" || summary.run === "stopped") && touchedAt > row.endedAt;
			if (!answered && !broke && joined)
				return void (await store.unfollow({ session, crew, told: true, person }, root));
			if (summary.run === "busy" || (!answered && !broke)) return;
			const answer = answered ? await newestAnswer(runtime.value.host, session, root) : undefined;
			const words = answered
				? answer?.text
				: `${summary.run === "failed" ? "Its run failed" : "It was stopped"}${summary.reason === undefined ? "" : `: ${summary.reason}`}`;
			const text = (words ?? "It left no closing message.").slice(0, TEXT_MAX);
			const outcome = answered ? ("answered" as const) : (summary.run as "failed" | "stopped");
			const head =
				outcome === "answered" ? "[This project session's report]" : `[This project session's run ${outcome}]`;
			const name = await nameOf(session, root);
			// An answer's run is named as the crew's own reports name it, so one that is told by both is told once.
			const run = answer === undefined ? `end-${Math.max(summary.answeredAt, touchedAt)}` : String(answer.entry);
			// Whether the captain may still hear of it is asked again as it is delivered.
			await tell(
				{
					captain,
					session,
					run,
					name,
					text: `${head}\n${withoutHead(text)}`,
					outcome,
					words: text,
					from: "project",
				},
				root,
			);
			if (joined) return void (await store.unfollow({ session, crew, told: true, person }, root));
			await store.seen({ session, answeredAt: summary.answeredAt, endedAt: touchedAt }, root);
		};

		const look = async (context: Context): Promise<void> => {
			if (looking) {
				again = true;
				return;
			}
			looking = true;
			try {
				while (context.abortSignal?.aborted !== true) {
					const rows = await store.allFollowed({}, context);
					for (const [session, { stop }] of guarded) if (!rows.some((row) => row.session === session)) stop();
					// Nothing to look at: the next one added starts it again.
					if (rows.length === 0 && !again) return;
					again = false;
					await runtime.value.host.root(async (root) => {
						// A session archived meanwhile has no facts: it is looked at again once it is back.
						const facts = await (await root.get(Things, {})).factsOf(
							{ rows: rows.map((row) => row.session) },
							root,
						);
						const looks = rows.map(async (row) => {
							const now = facts.find((each) => each.row === row.session);
							if (now === undefined || now.summary === null || (resting.get(row.session) ?? 0) > Date.now())
								return;
							resting.delete(row.session);
							guard(row, context);
							try {
								// Cast: Pi checks a session's summary against its kind's.
								await lookAt(row, now.summary as SessionSummary, now.touchedAt, root);
							} catch (error) {
								if (context.abortSignal?.aborted === true) return;
								resting.set(row.session, Date.now() + REST);
								reportError(`captains: session ${row.session} could not be followed`, error, context);
							}
						});
						await Promise.all(looks);
					}, context);
					await pause(EVERY, context);
				}
			} finally {
				looking = false;
			}
		};
		const start = () => {
			const now = life;
			if (now === undefined) return;
			void look(now).catch((error) => {
				if (now.abortSignal?.aborted !== true) reportError("captains: sessions are not followed now", error, now);
			});
		};
		self.onLive(async (ctx) => {
			life = ctx;
			start();
			await untilAborted(ctx).finally(() => {
				life = undefined;
				guarded.clear();
			});
		});
		return {
			look: async () => {
				start();
				return null;
			},
		};
	});
	contribute(host, captainsPlugin.id("followed-kept"), (self) => void self.get(FollowedSessions, {}));
}
