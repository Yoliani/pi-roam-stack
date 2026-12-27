// A captain's access outside its own place: ordinary Pi roles of its chat's agents, which a person gives it as
// themselves. This file keeps what was given and by whom, and takes it back once somebody else could steer the captain
// (`steerers.ts`): they could act through that role. Pi makes the chat Private by itself; here the whole place is.
//
// The server sets the roles during the person's own call, and as them: through the same `Workspace.setRole` that Share
// calls, in a scope with the caller's principal (`as`), so Pi checks their right and writes the row as theirs. A role and
// its record so come in one turn: nothing given can arrive after it was taken back, whatever the page does meanwhile.
//
// The end is asked for in three ways, each enough alone but for its delay: a watch (some milliseconds), a look every few
// seconds and at the server's start, and before each tool the captain calls (`standing`).
//
// Only what was given here is ever taken back by itself. A role someone gave under Share is shown, and left alone.

import {
	type Context,
	type Ctx,
	contribute,
	epochNow,
	type FacetHost,
	forbidden,
	invalid,
	isChordError,
	method,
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
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { type AccessNow, type AccessWish, Captain } from "./contract.ts";
import { pause } from "./held.ts";
import { sessionsIn } from "./members.ts";
import { messages } from "./messages.ts";
import { captainsPlugin } from "./plugin.ts";
import type { Led } from "./starts.ts";
import { isAdminAt, onSteerers, rolesAt, type Shared, type Steerers, steerersOf } from "./steerers.ts";
import { type AccessRow, CaptainStore, type GivenRole } from "./store.ts";

type Root = Ctx<PiRoamPrincipal>;

/** How long between two looks at the captains with access, in ms. */
const EVERY = 5_000;

/** How long after a make its page gives what was chosen in it without asking again, in ms. */
const A_WHILE = 3_600_000;

/** What touches a captain's access, one after the other: this server's memory, as what waits for its turn is. */
const turns = new Map<WorkspaceId, Promise<unknown>>();

function inTurn<T>(captain: WorkspaceId, act: () => Promise<T>): Promise<T> {
	const turn = (turns.get(captain) ?? Promise.resolve()).then(act);
	const settled = turn.catch(() => undefined);
	turns.set(captain, settled);
	void settled.then(() => turns.get(captain) === settled && turns.delete(captain));
	return turn;
}

/** The role the agents of session `session` were given right at `workspace`. */
async function roleOf(session: SessionId, workspace: WorkspaceId, root: Root): Promise<Shared | undefined> {
	return (await rolesAt(workspace, root)).find(
		({ party, rowHere }) => rowHere && party.kind === "agent" && party.session === session,
	);
}

/**
 * Takes back the role `row` was stored for, if it is there; answers whether it is known to be gone. It isn't while its
 * place is archived: Pi keeps the role there, out of reach, and a restore would bring it back.
 */
async function takeBack(row: AccessRow, root: Root): Promise<boolean> {
	try {
		const role = await roleOf(row.session, row.place, root);
		// An archived session's role isn't listed, and comes back with it.
		if (role === undefined) return !(await isArchived(row.session, root));
		// Its own role there can't be told now, and adds nothing: it goes once that shows.
		if (isHidden(role)) return false;
		if (!isGiven(role, row)) return true;
		const place = withTicks(await root.get(Workspace, { workspace: row.place }), "share");
		await place?.unsetRole({ party: { kind: "agent", session: row.session } }, root);
		return place !== undefined;
	} catch (error) {
		if (isAway(error)) return !(await isKept(row.place, root));
		throw error;
	}
}

/** Whether `workspace` is archived now. */
export async function isArchived(workspace: WorkspaceId, root: Root): Promise<boolean> {
	const found = await (await root.get(Things, {})).archivedOf({ workspaces: [workspace] }, root);
	return found.some(({ archived }) => archived);
}

/** Whether a call failed as its place is archived or gone. */
const isAway = (error: unknown) => isChordError(error, "forbidden") || isChordError(error, "gone");

/** Whether place `workspace` still exists, archived or not. */
async function isKept(workspace: WorkspaceId, root: Root): Promise<boolean> {
	return (await (await root.get(Things, {})).archivedOf({ workspaces: [workspace] }, root)).length > 0;
}

/**
 * Which of the roles `row` knows `role` is, if any: the one last asked for, or while that isn't known to be set, one from
 * before it.
 */
const givenAs = (role: Shared | undefined, { person, had, ...row }: AccessRow): GivenRole | undefined =>
	[{ role: row.role, person }, ...had].find(
		(each) => role?.role === each.role && role.by.kind === "person" && role.by.person === each.person,
	);

/** Whether an Admin role from above, or an elevation, stands before the one set right there: Pi lists what decides. */
const isHidden = (role: Shared | undefined): boolean =>
	role !== undefined && (role.from !== null || role.elevation?.decides === true);

const isGiven = (role: Shared | undefined, row: AccessRow): boolean => givenAs(role, row) !== undefined;

/**
 * Looks at the access of captain `captain` and takes back what may not stand; answers why, `""` while it stands or there
 * is none.
 */
export const settle = (captain: WorkspaceId, root: Root): Promise<string> =>
	inTurn(captain, () => settleNow(captain, root));

async function settleNow(captain: WorkspaceId, root: Root): Promise<string> {
	const store = await root.get(CaptainStore, {});
	const rows = await store.accessOf({ captain }, root);
	// Its place was archived as it ended: it goes once that is restored.
	for (const row of rows)
		if (row.ended !== "" && !row.cleared && (await takeBack(row, root)))
			await store.clearAccess({ captain, place: row.place }, root);
	const live = rows.filter(({ ended }) => ended === "");
	const [first] = live;
	if (first === undefined) return "";
	const { session } = first;
	const led = await store.of({ captain }, root);
	const isChat = led?.session === session;
	// An archived captain, or one whose chat is, rests, and Pi holds its roles back until it is restored.
	if (isChat && ((await isArchived(captain, root)) || (await isArchived(session, root)))) return "";
	if (!isChat || !(await sessionsIn(captain, root)).some((each) => each.session === session)) {
		await end(captain, live, "chat", root);
		return "chat";
	}
	const givers = new Set<PersonId>();
	for (const row of live) {
		try {
			const role = await roleOf(row.session, row.place, root);
			if (isHidden(role)) {
				for (const { person } of [row, ...row.had]) givers.add(person);
				continue;
			}
			const stands = givenAs(role, row);
			// Taken back or changed under Share: that is someone's own act, and theirs from now on.
			if (stands === undefined) await store.dropAccess({ captain, place: row.place }, root);
			else {
				// A change was cut off before or after its role was set.
				if (row.had.length > 0) await store.knowAccess({ captain, place: row.place, stands }, root);
				givers.add(stands.person);
			}
		} catch (error) {
			if (!isAway(error)) throw error;
			// Archived, it keeps the role, and this must know of it when it is restored.
			if (await isKept(row.place, root)) for (const { person } of [row, ...row.had]) givers.add(person);
			else await store.dropAccess({ captain, place: row.place }, root);
		}
	}
	for (const person of givers) {
		const why = whyNot(await steerersOf(captain, person, session, root));
		if (why === "") continue;
		await end(captain, await liveOf(captain, root), why, root);
		return why;
	}
	return "";
}

/** Why a captain others could steer so may not keep its access; `""`: it may. */
function whyNot({ isPrivate, others, editors }: Steerers): string {
	if (!isPrivate) return "open";
	if (others.length > 0) return `others:${others.join(", ")}`;
	return editors.length > 0 ? `above:${editors.join(", ")}` : "";
}

/** Takes back the roles `rows` were stored for, and keeps why. */
async function end(captain: WorkspaceId, rows: readonly AccessRow[], why: string, root: Root): Promise<void> {
	const store = await root.get(CaptainStore, {});
	for (const row of rows) {
		// Stored first: stopped in between, the next look takes the role back.
		await store.endAccess({ captain, place: row.place, why, at: epochNow() }, root);
	}
	// One may hide another below it: again as long as that shows more of them.
	for (let left = rows, before = left.length + 1; left.length < before; ) {
		before = left.length;
		const still: AccessRow[] = [];
		for (const row of left)
			if (await takeBack(row, root)) await store.clearAccess({ captain, place: row.place }, root);
			else still.push(row);
		left = still;
	}
}

/** Takes back what was given to captain `captain`: a person wants it so, or it gets another chat. */
export const endAll = (captain: WorkspaceId, why: string, root: Root): Promise<void> =>
	inTurn(captain, async () => end(captain, await liveOf(captain, root), why, root));

async function liveOf(captain: WorkspaceId, root: Root): Promise<AccessRow[]> {
	const rows = await (await root.get(CaptainStore, {})).accessOf({ captain }, root);
	return rows.filter(({ ended }) => ended === "");
}

/** Whether the places `places` may be given: each one a place that holds others, none of it in a captain. */
async function checkPlaces(places: readonly WorkspaceId[], person: PersonId, root: Root): Promise<void> {
	for (const workspace of places) {
		if (!(await isAdminAt(person, workspace, root)))
			throw forbidden("captains: you can give a captain only what you are an Admin of", {
				message: messages.message("accessNotYours"),
			});
		const { kind, leaf } = await kindOf(workspace, root);
		if (leaf || kind === Captain.name) throw invalid("args", "captains: access is given at a project or a place");
	}
}

async function kindOf(workspace: WorkspaceId, root: Root) {
	const { kind, parent } = await until((await root.get(Workspace, { workspace })).info, () => true, root);
	if (parent === null) return { kind, leaf: false };
	const { rows } = await until((await root.get(Workspace, { workspace: parent })).children, () => true, root);
	return { kind, leaf: rows.find((each) => each.workspace === workspace)?.leaf ?? true };
}

/**
 * Gives captain `led` role `wish.role` at `wish.places` for person `person`, who asked for it, in place of what it was
 * given before, and makes its place Private. Refused with the names of those who could steer it besides them.
 */
export const give = (led: Led, wish: AccessWish, person: PersonId, as: As, root: Root): Promise<void> =>
	inTurn(led.captain, () => giveNow(led, wish, person, as, root));

/** Runs an act as the person whose call this is, with what Pi lets them do. */
export type As = <T>(act: (own: Root) => Promise<T>) => Promise<T>;

async function giveNow(led: Led, wish: AccessWish, person: PersonId, as: As, root: Root): Promise<void> {
	const { captain, crew, session } = led;
	const places = [...new Set(wish.places)];
	await settleNow(captain, root);
	await checkPlaces(places, person, root);
	if (!(await isAdminAt(person, captain, root)))
		throw forbidden("captains: making the captain's place Private takes Admin there", {
			message: messages.message("accessNotAdminHere"),
		});
	if (!(await sessionsIn(captain, root)).some((each) => each.session === session))
		throw forbidden("captains: this captain has no chat now", { message: messages.message("accessNoChat") });
	const steerers = await steerersOf(captain, person, session, root);
	refuse(steerers);
	const before = await liveOf(captain, root);
	for (const place of places) {
		const role = await roleOf(session, place, root);
		const own = before.find((row) => row.place === place);
		if (role !== undefined && (own === undefined || !(isHidden(role) || isGiven(role, own))))
			throw forbidden("captains: someone gave this captain a role there under Share", {
				message: messages.message("accessByHand"),
			});
	}
	const store = await root.get(CaptainStore, {});
	/** What the person's Share of `workspace` lets them do. */
	const shareOf = async (workspace: WorkspaceId, own: Root) => {
		const share = withTicks(await own.get(Workspace, { workspace }), "share");
		if (share === undefined)
			throw forbidden("captains: you can give a captain only what you are an Admin of", {
				message: messages.message("accessNotYours"),
			});
		return share;
	};
	await as(async (own) => (await shareOf(captain, own)).setPrivate({ private: true }, own));
	const dropped = before.filter((row) => !places.includes(row.place));
	await end(captain, dropped, "changed", root);
	// Stored first, beside what each place has until its new role is known to be set: whichever of them Pi has after a
	// failure or a stop, it is known as given here.
	const { role } = wish;
	await store.allowAccess({ captain, crew, session, person, role, places, at: epochNow() }, root);
	try {
		const party = { kind: "agent", session } as const;
		for (const place of places) {
			await as(async (own) => (await shareOf(place, own)).setRole({ party, role }, own));
			await store.knowAccess({ captain, place, stands: { role, person } }, root);
		}
		// Somebody let in meanwhile.
		refuse(await steerersOf(captain, person, session, root));
	} catch (error) {
		// Places it had keep what stands there; the new ones go again. What fails here too, the next look does.
		try {
			const isNew = ({ place }: AccessRow) => !before.some((row) => row.place === place);
			await end(captain, (await liveOf(captain, root)).filter(isNew), "changed", root);
			await settleNow(captain, root);
		} catch (left) {
			reportError(`captains: the access of ${captain} could not be put right`, left, root);
		}
		await (await root.get(AccessGuard, {})).look({}, root);
		throw error;
	}
	await store.dropWish({ crew }, root);
	await (await root.get(AccessGuard, {})).look({}, root);
}

/** Throws with the names of those who could steer a captain, if there are any. */
function refuse({ others, editors }: Steerers): void {
	if (others.length > 0)
		throw forbidden(`captains: others could steer this captain: ${others.join(", ")}`, {
			message: messages.message("accessOthers", others.join(", ")),
		});
	if (editors.length > 0)
		throw forbidden(`captains: others can change what this captain gets from above: ${editors.join(", ")}`, {
			message: messages.message("accessEditors", editors.join(", ")),
		});
}

/** What the captain `led` may do outside its place, who else is there, and what ended, for person `person`. */
export async function accessNow(led: Led, person: PersonId, root: Root): Promise<AccessNow> {
	const { captain, session } = led;
	const ended = await settle(captain, root);
	const store = await root.get(CaptainStore, {});
	const rows = await store.accessOf({ captain }, root);
	const live = rows.filter((row) => row.ended === "");
	const given: AccessNow["given"][number][] = [];
	const byHand: AccessNow["byHand"][number][] = [];
	for (const place of await placesWithRole(session, captain, root)) {
		const row = live.find((each) => each.place === place.workspace);
		if (row !== undefined && isHidden(place.role)) given.push({ place: place.workspace, role: row.role });
		else if (row !== undefined && isGiven(place.role, row))
			given.push({ place: place.workspace, role: place.role.role });
		else byHand.push({ place: place.workspace, role: place.role.role });
	}
	const away = live.filter((row) => !given.some(({ place }) => place === row.place));
	const wish = await store.wishOf({ crew: led.crew }, root);
	const { others, editors, admins } = await steerersOf(captain, person, session, root);
	const newest = rows.filter((row) => row.ended !== "" && row.ended !== "changed").sort((a, b) => b.at - a.at)[0];
	return {
		given,
		away: away.map(({ place, role }) => ({ place, role })),
		byHand,
		others: [...others],
		editors: [...editors],
		above: [...admins],
		wish: wish?.person === person ? { access: wish.access, isNew: epochNow() - wish.at < A_WHILE } : null,
		ended: ended !== "" ? ended : live.length > 0 ? "" : (newest?.ended ?? ""),
	};
}

/** Every place outside `captain` where the agents of session `session` have a role of their own, from Pi down. */
async function placesWithRole(session: SessionId, captain: WorkspaceId, root: Root) {
	const found: { readonly workspace: WorkspaceId; readonly role: Shared }[] = [];
	const visit = async (workspace: WorkspaceId): Promise<void> => {
		const role = await roleOf(session, workspace, root);
		if (role !== undefined) found.push({ workspace, role });
		const { rows } = await until((await root.get(Workspace, { workspace })).children, () => true, root);
		for (const { workspace: below, leaf, presence } of rows) {
			if (below === captain || presence.kind !== "present") continue;
			if (!leaf) await visit(below);
			else if (presence.access.count > 0) {
				const own = await roleOf(session, below, root);
				if (own !== undefined) found.push({ workspace: below, role: own });
			}
		}
	};
	await visit(await (await root.get(Things, {})).pi({}, root));
	return found;
}

/** Looks after the access of every captain that has some, for as long as the server runs. */
export const AccessGuard = captainsPlugin.local("access-guard", {
	version: 1,
	params: {},
	members: {
		/** Looks from now on: a captain was just given some. */
		look: method(obj({})),
	},
});

/** Serves `AccessGuard` on `host`, and holds it so it runs by itself. */
export function serveAccess(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(AccessGuard, (_params, self) => {
		const store = self.get(CaptainStore, {});
		const runtime = self.registry(ServerRuntime);
		const watched = new Map<WorkspaceId, () => void>();
		let life: Context | undefined;
		let looking = false;
		let again = false;

		const settled = (captain: WorkspaceId, context: Context) =>
			runtime.value.host
				.root((root) => settle(captain, root), context)
				.catch((error) => {
					if (context.abortSignal?.aborted !== true)
						reportError(`captains: the access of ${captain} could not be looked at`, error, context);
				});

		/** Settles captain `captain` as soon as who could steer it changes. */
		const watch = (captain: WorkspaceId, context: Context) => {
			if (watched.has(captain)) return;
			const scope = withCancel(context);
			watched.set(captain, () => scope.cancel());
			void onSteerers(runtime.value.host, captain, () => settled(captain, context), scope.context)
				// Archived or gone: the next look decides.
				.catch(() => undefined)
				.finally(() => {
					scope.cancel();
					watched.delete(captain);
				});
		};

		const look = async (context: Context): Promise<void> => {
			if (looking) {
				again = true;
				return;
			}
			looking = true;
			try {
				while (context.abortSignal?.aborted !== true) {
					again = false;
					const captains = await store.withAccess({}, context);
					for (const [captain, stop] of watched) if (!captains.includes(captain)) stop();
					if (captains.length === 0 && !again) return;
					for (const captain of captains) watch(captain, context);
					await Promise.all(captains.map((captain) => settled(captain, context)));
					await pause(EVERY, context);
				}
			} finally {
				looking = false;
			}
		};
		const start = () => {
			const now = life;
			if (now !== undefined)
				void look(now).catch((error) => {
					if (now.abortSignal?.aborted !== true) reportError("captains: access is not looked after", error, now);
				});
		};
		self.onLive(async (ctx) => {
			life = ctx;
			start();
			await untilAborted(ctx).finally(() => {
				life = undefined;
				watched.clear();
			});
		});
		return {
			look: async () => {
				start();
				return null;
			},
		};
	});
	contribute(host, captainsPlugin.id("access-kept"), (self) => void self.get(AccessGuard, {}));
}
