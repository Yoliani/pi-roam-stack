// Starting a crew session: within the captain's limit, and whole or not at all.
//
// The limit counts the crew at work now. A captain's starts take turns from that count until the new session is made
// and stored as started, from when on it counts (`crewOf`), so two at once never both take the last place. The turns are
// this server's memory, as the starts waiting for them are; what is counted is stored, so a restart changes nothing.

import {
	BACKGROUND_CONTEXT,
	type Ctx,
	epochNow,
	forbidden,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
	sessionOf,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, type ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { type LocationChoiceInput, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { Role } from "./contract.ts";
import { onSession } from "./control.ts";
import { isSpent } from "./goals.ts";
import { crewOf } from "./members.ts";
import { CAPTAINS } from "./plugin.ts";
import { type CaptainRow, CaptainStore } from "./store.ts";
import { crewTool } from "./texts.ts";

/** A captain whose chat is made, by its name now. */
export type Led = CaptainRow & { readonly session: SessionId };

/** Who the captain's messages to its crew are by. */
export const authorOf = (led: Led) => ({ kind: "agent", session: led.session, name: led.name }) as const;

type Start = {
	readonly name: string;
	readonly brief: string;
	readonly role?: Role | undefined;
	readonly location?: LocationChoiceInput;
	readonly model?: ModelChoice | undefined;
};

type Root = Ctx<PiRoamPrincipal>;
type Host = ServerRuntime["host"];

/**
 * The one way crew sessions are started: made, stored and given its brief for the captain, in the caller's `ctx`. When
 * one of these fails, the session is archived and the first error is thrown.
 */
export function startsInTurn() {
	const turns = new Map<WorkspaceId, Promise<unknown>>();
	const inTurn = <T>(captain: WorkspaceId, act: () => Promise<T>): Promise<T> => {
		const turn = (turns.get(captain) ?? Promise.resolve()).then(act);
		turns.set(
			captain,
			turn.catch(() => undefined),
		);
		return turn;
	};
	return async (host: Host, led: Led, { brief, role, ...asked }: Start, ctx: Root): Promise<SessionId> => {
		let made: SessionId | undefined;
		try {
			// In the server's own context: a caller gone meanwhile must not hide the session made from the undoing below.
			const session = await inTurn(led.captain, () =>
				host.root(async (root) => {
					ctx.abortSignal?.throwIfAborted();
					await checkPlace(led, root);
					made = await makeMember(led.captain, asked, root);
					const row = { session: made, crew: led.crew, role: role ?? ("" as const), startedAt: epochNow() };
					await (await root.get(CaptainStore, {})).addStarted(row, root);
					return made;
				}, BACKGROUND_CONTEXT),
			);
			const input = { text: brief, author: authorOf(led), requestId: "brief" };
			await onSession(host, session, ctx, (control, root) => control.send(input, root));
			return session;
		} catch (error) {
			if (made !== undefined) await undo(host, led.captain, made);
			throw error;
		}
	};
}

/**
 * The waits before each look at who works, in ms: a session that ended or was stopped says so a moment after its captain
 * hears of it, so a start right after a report is not refused for the place that report freed.
 */
const LOOKS = [0, 500, 1_500];

/** Refused while a person paused the goal, and once its budget is spent. */
async function checkGoal(led: Led, root: Root): Promise<void> {
	const goal = await (await root.get(CaptainStore, {})).running({ crew: led.crew }, root);
	if (goal?.status === "paused")
		throw forbidden(
			`captains: goal ${goal.goal} is paused, so nothing was started. The person who paused it decides when it goes ` +
				"on: end your turn and wait until they resume or end the goal, you are told then. What already works goes on.",
		);
	if (goal !== null && isSpent(goal))
		throw forbidden(
			`captains: your crew spent the budget of goal ${goal.goal} ($${goal.terms.budget}), so nothing was started. What ` +
				"already works goes on. Tell the person what is done and what is left, and ask them to raise the budget under " +
				"Goal at the top of your screen, or to end the goal.",
		);
}

/** Refused as `checkGoal` says, and while as many of the crew work as the captain's limit now allows. */
async function checkPlace(led: Led, root: Root): Promise<void> {
	const store = await root.get(CaptainStore, {});
	let limit = led.crewLimit;
	let working = 0;
	for (const wait of LOOKS) {
		await pause(wait);
		// Each time anew: a person may decide while it waits.
		await checkGoal(led, root);
		limit = (await store.of({ captain: led.captain }, root))?.crewLimit ?? limit;
		working = (await crewOf(led, root)).filter(({ state }) => state === "working").length;
		if (working < limit) return;
	}
	throw forbidden(
		`captains: ${working} of your crew are at work and your limit is ${limit}, so nothing was started. End your turn ` +
			`and start it when a report has come, stop one with ${crewTool("stop")}, or ask the person to raise the crew ` +
			"limit at the top of your screen.",
	);
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function makeMember(
	captain: WorkspaceId,
	{ name, location, model }: Omit<Start, "brief" | "role">,
	root: Root,
): Promise<SessionId> {
	const input = { ...(location === undefined ? {} : { location }), ...(model === undefined ? {} : { model }) };
	const things = await root.get(Things, {});
	const asked = { workspace: captain, name, input, by: CAPTAINS };
	return sessionOf((await makeWorkspace(things, SessionWorkspace, asked, root)).workspace);
}

/** The waits before each try to archive, in ms: Pi refuses it for the moment a session just made is still set up. */
const ARCHIVE_TRIES = [0, 250, 1_000, 5_000];

/**
 * Takes back a start that failed. A brief that did arrive, its answer lost, may have the session at work already:
 * archiving ends that too, so the captain can start it again.
 */
const undo = (host: Host, captain: WorkspaceId, session: SessionId): Promise<void> =>
	// First: without its row, a session that can't be archived holds no place.
	archiveSoon(host, captain, session, async (root) => {
		await (await root.get(CaptainStore, {})).dropStarted({ session }, root);
	});

/**
 * Archives session `session` right in `place`, just made and not to stay, once Pi takes that; `first` runs before each
 * try. In the server's own context, as the caller may be gone; a session that stays after all is reported.
 */
export async function archiveSoon(
	host: Host,
	place: WorkspaceId,
	session: SessionId,
	first?: (root: Root) => Promise<void>,
): Promise<void> {
	for (const [index, wait] of ARCHIVE_TRIES.entries()) {
		await pause(wait);
		try {
			await host.root(async (root) => {
				await first?.(root);
				await archive(place, session, root);
			}, BACKGROUND_CONTEXT);
			return;
		} catch (error) {
			if (index === ARCHIVE_TRIES.length - 1)
				reportError(`captains: session ${session}, whose start failed, is still there`, error, BACKGROUND_CONTEXT);
		}
	}
}

/** Archives session `session` right in `at`; `root` is the server's. */
export async function archive(at: WorkspaceId, session: SessionId, root: Root): Promise<void> {
	const place = withTicks(await root.get(Workspace, { workspace: at }), "move");
	if (place === undefined) throw forbidden("captains: this session can't be archived");
	await place.archiveWorkspace({ workspace: session, archived: true }, root);
}
