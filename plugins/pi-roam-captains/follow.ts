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
} from "@earendil-works/pi-roam/v1";
import { People, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import type { SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import type { CrewId } from "./contract.ts";
import { onSession } from "./control.ts";
import { pause, tell } from "./held.ts";
import { nameOf, sessionsIn } from "./members.ts";
import { messages } from "./messages.ts";
import { captainsPlugin } from "./plugin.ts";
import { archiveSoon, type Led } from "./starts.ts";
import { CaptainStore, type FollowedRow, type HeldRow } from "./store.ts";
import { newestAnswer, summaryOf } from "./transcript.ts";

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
	return (await mayShare(person, session, root)) && !(await isIn(captain, session, root));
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
 * send. Without, it has begun already, and the captain hears of its runs from now on. Safe to repeat.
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
	const known = (await store.followedRow({ session }, root))?.crew === led.crew;
	if (brief === undefined || known) {
		const summary = await summaryOf(session, root);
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

		/** Tells what is new in the session of `row`, if a run of it ended since it was told last. */
		const lookAt = async (row: FollowedRow, summary: SessionSummary, touchedAt: EpochMs, root: Root) => {
			const { session, captain, crew } = row;
			if (!(await mayShare(row.person, session, root))) {
				// Archived just now, it is nobody's to read, and still followed once it is back.
				if ((await summaryOf(session, root)) !== undefined)
					await store.unfollow({ session, crew, told: false }, root);
				return;
			}
			const joined = await isIn(captain, session, root);
			const answered = summary.answeredAt > row.answeredAt;
			// One that joined the crew tells of its runs itself; an answer from just before is told here, by the same run.
			const broke = !joined && (summary.run === "failed" || summary.run === "stopped") && touchedAt > row.endedAt;
			if (!answered && !broke && joined) return void (await store.unfollow({ session, crew, told: true }, root));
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
				{ captain, session, run, name, text: `${head}\n${text}`, outcome, words: text, from: "project" },
				root,
			);
			if (joined) return void (await store.unfollow({ session, crew, told: true }, root));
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
