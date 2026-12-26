// The sessions a person started in a project for a captain: ordinary sessions of theirs, outside the captain's place.
// The captain hears how each of their runs ends and may read them, on the word of the person who started them: it is
// stored with their name, holds only while they are Admin of that session, and they take it back in the captain's
// settings. So a captain never reads more than that person could show it, and gets no role of its own there.
//
// Such a session's worker knows nothing of the captain. What it does is read from its row's facts, which Pi keeps for
// every list, a look every few seconds: a look also finds a session again that was archived meanwhile, or this Pi's
// restart, where a hold of it would have ended.

import {
	type Context,
	type Ctx,
	callerKeyOf,
	contribute,
	type EpochMs,
	type FacetHost,
	forbidden,
	method,
	obj,
	type PersonId,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
	untilAborted,
} from "@earendil-works/pi-roam/v1";
import { People, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import type { SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import { onSession } from "./control.ts";
import { pause, tell } from "./held.ts";
import { nameOf } from "./members.ts";
import { messages } from "./messages.ts";
import { captainsPlugin } from "./plugin.ts";
import type { Led } from "./starts.ts";
import { CaptainStore, type FollowedRow } from "./store.ts";

type Root = Ctx<PiRoamPrincipal>;

/** How long between two looks at the sessions followed, in ms. */
const EVERY = 2_000;

/** How long a session rests after a look at it failed, in ms. */
const REST = 60_000;

/** How far back a look reads for the newest answer: enough entries for a run full of tool calls. */
const ENTRIES = 40;

/** The longest report told; the captain reads the rest in the session. */
const TEXT_MAX = 20_000;

/** Whether person `person` may let others into session `session` now: Share there, which is Admin's. */
export async function mayShare(person: PersonId, session: SessionId, root: Root): Promise<boolean> {
	const things = await root.get(Things, {});
	const key = callerKeyOf({ kind: "person", person });
	const answer = await things.answerOf({ workspace: session, thing: session, callerKey: key }, root);
	return answer?.ticks.includes("share") === true;
}

/** Whether captain `led` follows session `session` now, by the word of someone who may still give it. */
export async function follows(led: Led, session: SessionId, root: Root): Promise<boolean> {
	const row = await (await root.get(CaptainStore, {})).followedRow({ session }, root);
	return row !== null && row.crew === led.crew && (await mayShare(row.person, session, root));
}

/**
 * Follows session `session`, which `person` just made, for captain `led`, and gives it `brief` as that person's first
 * message: they read it and pressed the button that sends it. Safe to repeat.
 */
export async function follow(
	host: ServerRuntime["host"],
	led: Led,
	{ session, person, brief, at }: { session: SessionId; person: PersonId; brief: string; at: EpochMs },
	root: Root,
): Promise<void> {
	if (!(await mayShare(person, session, root)))
		throw forbidden("captains: only an Admin of a session lets a captain follow it", {
			message: messages.message("followNeedsAdmin"),
		});
	const store = await root.get(CaptainStore, {});
	await store.follow({ session, crew: led.crew, captain: led.captain, person, at }, root);
	const name = (await (await root.get(People, {})).named({ person }, root))?.name ?? "";
	const author = { kind: "person", person, name } as const;
	await onSession(host, session, root, (control, own) =>
		control.send({ text: brief, author, requestId: "brief" }, own),
	);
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
			const { session, captain } = row;
			const answered = summary.answeredAt > row.answeredAt;
			const broke = (summary.run === "failed" || summary.run === "stopped") && touchedAt > row.endedAt;
			if (summary.run === "busy" || (!answered && !broke)) return;
			if (!(await mayShare(row.person, session, root))) {
				await store.unfollow({ session, crew: row.crew }, root);
				return;
			}
			const words = answered
				? (
						await onSession(runtime.value.host, session, root, (control, own) =>
							control.answer({ entries: ENTRIES }, own),
						)
					).answers.at(-1)?.text
				: `${summary.run === "failed" ? "Its run failed" : "It was stopped"}${summary.reason === undefined ? "" : `: ${summary.reason}`}`;
			const text = (words ?? "It left no closing message.").slice(0, TEXT_MAX);
			const outcome = answered ? ("answered" as const) : (summary.run as "failed" | "stopped");
			const head =
				outcome === "answered" ? "[This project session's report]" : `[This project session's run ${outcome}]`;
			const name = await nameOf(session, root);
			const run = `end-${Math.max(summary.answeredAt, touchedAt)}`;
			await tell({ captain, session, run, name, text: `${head}\n${text}`, outcome, words: text }, root);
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
