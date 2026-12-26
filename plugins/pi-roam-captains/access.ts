// A captain's access outside its own place: ordinary Pi roles of its chat's agents, which a person gives it as
// themselves. This file keeps what was given and by whom, and takes it back once somebody else could steer the captain:
// whoever can write to it, its rules or its crew could act through that role. Pi makes the chat Private by itself; here
// the captain's whole place is, and nobody but the giver may have a role in it, in its sessions or on its documents.
//
// The end is asked for in three ways, each enough alone but for its delay: a watch of the place (some milliseconds), a
// look every few seconds and at the server's start, and before each tool the captain calls (`standing`).
//
// Only what was given here is ever taken back by itself. A role someone gave under Share is shown, and left alone.

import {
	type Context,
	type Ctx,
	callerKeyOf,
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
	ShareList,
	type ShareRow,
	type Static,
	sessionOf,
	ThingsList,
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
import { type AccessRow, CaptainStore } from "./store.ts";

type Root = Ctx<PiRoamPrincipal>;
type Shared = Static<typeof ShareRow>;

/** How long between two looks at the captains with access, in ms. */
const EVERY = 5_000;

/**
 * How long what was allowed may take to become a role, and what was ended is still taken back when it appears, in ms: the
 * person's browser sets the role itself, right after it was allowed.
 */
const SETTLING = 15_000;

/** Whether person `person` is an Admin of `workspace` now: who may give roles there. */
export async function isAdminAt(person: PersonId, workspace: WorkspaceId, root: Root): Promise<boolean> {
	const key = callerKeyOf({ kind: "person", person });
	const answer = await (await root.get(Things, {})).answerOf({ workspace, thing: workspace, callerKey: key }, root);
	return answer?.ticks.includes("share") === true;
}

/** Everyone with a role at `workspace`, or on `thing` there. */
async function rolesAt(workspace: WorkspaceId, root: Root, thing = ""): Promise<readonly Shared[]> {
	const list = await root.get(ShareList, { workspace, thing } as never);
	return (await until(list.list, () => true, root)).rows;
}

/** The role the agents of session `session` were given right at `workspace`. */
async function roleOf(session: SessionId, workspace: WorkspaceId, root: Root): Promise<Shared | undefined> {
	return (await rolesAt(workspace, root)).find(
		({ party, rowHere }) => rowHere && party.kind === "agent" && party.session === session,
	);
}

/** The names of those besides `person` who have a role in captain `captain`'s place, its sessions or its things. */
async function othersIn(captain: WorkspaceId, person: PersonId, chat: SessionId, root: Root): Promise<string[]> {
	const found = new Map<string, string>();
	const add = (rows: readonly Shared[], own: SessionId) => {
		for (const { party, rowHere, elevation, partyKey, name, unnamed } of rows) {
			if (!rowHere && elevation?.from !== null) continue;
			if (party.kind === "person" && party.person === person) continue;
			// A session's own agents, and the captain's.
			if (party.kind === "agent" && (party.session === own || party.session === chat)) continue;
			found.set(partyKey, unnamed || name === "" ? "?" : name);
		}
	};
	add(await rolesAt(captain, root), chat);
	const place = await root.get(Workspace, { workspace: captain });
	const { rows } = await until(place.children, () => true, root);
	for (const { workspace } of rows) add(await rolesAt(workspace, root), sessionOf(workspace));
	const things = await root.get(ThingsList, { workspace: captain, kind: "", from: "here" } as never);
	for (const { thing } of (await until(things.list, () => true, root)).rows)
		add(await rolesAt(captain, root, thing), chat);
	return [...found.values()];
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
async function isArchived(workspace: WorkspaceId, root: Root): Promise<boolean> {
	const found = await (await root.get(Things, {})).archivedOf({ workspaces: [workspace] }, root);
	return found.some(({ archived }) => archived);
}

/** Whether a call failed as its place is archived or gone. */
const isAway = (error: unknown) => isChordError(error, "forbidden") || isChordError(error, "gone");

/** Whether place `workspace` still exists, archived or not. */
async function isKept(workspace: WorkspaceId, root: Root): Promise<boolean> {
	return (await (await root.get(Things, {})).archivedOf({ workspaces: [workspace] }, root)).length > 0;
}

/** Whether `role` is the one `row` was stored for: given by that person, as it was given. */
const isGiven = (role: Shared | undefined, row: AccessRow): boolean =>
	role !== undefined && role.role === row.role && role.by.kind === "person" && role.by.person === row.person;

/**
 * Looks at the access of captain `captain` and takes back what may not stand; answers why, `""` while it stands or there
 * is none.
 */
export async function settle(captain: WorkspaceId, root: Root): Promise<string> {
	const store = await root.get(CaptainStore, {});
	const rows = await store.accessOf({ captain }, root);
	const live = rows.filter(({ ended }) => ended === "");
	for (const row of rows) {
		if (row.ended === "" || row.cleared) continue;
		const isGone = await takeBack(row, root);
		// For a while longer: a browser that was told yes just before the end may set it yet.
		if (isGone && epochNow() - row.at > SETTLING) await store.clearAccess({ captain, place: row.place }, root);
	}
	const [first] = live;
	if (first === undefined) return "";
	const why = await whyNot(captain, first, root);
	if (why === undefined) return "";
	if (why !== "") {
		await end(captain, live, why, root);
		return why;
	}
	for (const row of live) {
		let role: Shared | undefined;
		try {
			role = await roleOf(row.session, row.place, root);
		} catch (error) {
			if (!isAway(error)) throw error;
			// Archived, it keeps the role, and this must know of it when it is restored.
			if (!(await isKept(row.place, root))) await store.dropAccess({ captain, place: row.place }, root);
			continue;
		}
		// Taken back or changed under Share meanwhile: that is someone's own act, and theirs from now on.
		if (!isGiven(role, row) && (role !== undefined || epochNow() - row.at > SETTLING))
			await store.dropAccess({ captain, place: row.place }, root);
	}
	return "";
}

/** Why captain `captain` may not keep what `row` is part of; `""`: it may; `undefined`: it can't be told now. */
async function whyNot(captain: WorkspaceId, row: AccessRow, root: Root): Promise<string | undefined> {
	const store = await root.get(CaptainStore, {});
	const led = await store.of({ captain }, root);
	const { session, person } = row;
	if (led?.session !== session) return "chat";
	const things = await root.get(Things, {});
	// An archived captain, or one whose chat is, rests, and Pi holds its roles back until it is restored.
	const [place, chat] = await things
		.archivedOf({ workspaces: [captain, session] }, root)
		.then((found) => [
			found.find((each) => each.workspace === captain),
			found.find((each) => each.workspace === session),
		]);
	if (place?.archived === true || chat?.archived === true) return undefined;
	if (!(await sessionsIn(captain, root)).some((each) => each.session === session)) return "chat";
	const info = await until((await root.get(Workspace, { workspace: captain })).info, () => true, root);
	if (!info.present || !info.private) return "open";
	const others = await othersIn(captain, person, session, root);
	return others.length === 0 ? "" : `others:${others.join(", ")}`;
}

/** Takes back the roles `rows` were stored for, and keeps why. */
async function end(captain: WorkspaceId, rows: readonly AccessRow[], why: string, root: Root): Promise<void> {
	const store = await root.get(CaptainStore, {});
	for (const row of rows) {
		// Stored first: stopped in between, the next look takes the role back.
		await store.endAccess({ captain, place: row.place, why, at: epochNow() }, root);
		const isGone = await takeBack(row, root);
		// A person's own word: a role they give under Share a moment later is meant.
		if (isGone && (why === "taken" || why === "changed"))
			await store.clearAccess({ captain, place: row.place }, root);
	}
}

/** Takes back what was given to captain `captain`, all of it or at `at`: a person wants it so, or it gets another chat. */
export async function endAll(captain: WorkspaceId, why: string, root: Root, at?: WorkspaceId): Promise<void> {
	const rows = await (await root.get(CaptainStore, {})).accessOf({ captain }, root);
	await end(
		captain,
		rows.filter(({ ended, place }) => ended === "" && (at === undefined || place === at)),
		why,
		root,
	);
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
 * Allows person `person` to give captain `led` role `wish.role` at `wish.places`, in place of what it was given before,
 * and makes its place Private. The person's own browser then sets the roles, as them; nothing is given here. Refused with
 * the names of those who could steer it besides them.
 */
export async function allow(led: Led, wish: AccessWish, person: PersonId, root: Root): Promise<void> {
	const { captain, crew, session } = led;
	const places = [...new Set(wish.places)];
	await settle(captain, root);
	await checkPlaces(places, person, root);
	if (!(await isAdminAt(person, captain, root)))
		throw forbidden("captains: making the captain's place Private takes Admin there", {
			message: messages.message("accessNotAdminHere"),
		});
	if (!(await sessionsIn(captain, root)).some((each) => each.session === session))
		throw forbidden("captains: this captain has no chat now", { message: messages.message("accessNoChat") });
	const others = await othersIn(captain, person, session, root);
	if (others.length > 0)
		throw forbidden(`captains: others could steer this captain: ${others.join(", ")}`, {
			message: messages.message("accessOthers", others.join(", ")),
		});
	const store = await root.get(CaptainStore, {});
	const before = (await store.accessOf({ captain }, root)).filter(({ ended }) => ended === "");
	for (const place of places) {
		const role = await roleOf(session, place, root);
		const own = before.find((row) => row.place === place);
		if (role !== undefined && (own === undefined || !isGiven(role, own)))
			throw forbidden("captains: someone gave this captain a role there under Share", {
				message: messages.message("accessByHand"),
			});
	}
	const place = withTicks(await root.get(Workspace, { workspace: captain }), "share");
	await place?.setPrivate({ private: true }, root);
	await end(
		captain,
		before.filter((row) => !places.includes(row.place)),
		"changed",
		root,
	);
	const at = epochNow();
	await store.allowAccess({ captain, crew, session, person, role: wish.role, places, at }, root);
	await (await root.get(AccessGuard, {})).look({}, root);
}

/** What the captain `led` may do outside its place, who else is there, and what ended, for person `person`. */
export async function accessNow(led: Led, person: PersonId, root: Root): Promise<AccessNow> {
	const { captain, session } = led;
	const ended = await settle(captain, root);
	const rows = await (await root.get(CaptainStore, {})).accessOf({ captain }, root);
	const live = rows.filter((row) => row.ended === "");
	const given: AccessNow["given"][number][] = [];
	const byHand: AccessNow["byHand"][number][] = [];
	for (const place of await placesWithRole(session, captain, root)) {
		const row = live.find((each) => each.place === place.workspace);
		if (row !== undefined && isGiven(place.role, row)) given.push({ place: place.workspace, role: row.role });
		else byHand.push({ place: place.workspace, role: place.role.role });
	}
	const waiting = live.filter((row) => !given.some(({ place }) => place === row.place));
	const newest = rows.filter((row) => row.ended !== "" && row.ended !== "changed").sort((a, b) => b.at - a.at)[0];
	const above = (await rolesAt(captain, root)).filter(
		({ party, rowHere, role }) =>
			!rowHere &&
			role === "admin" &&
			!(party.kind === "person" && party.person === person) &&
			!(party.kind === "agent" && party.session === session),
	);
	return {
		given,
		waiting: waiting.map(({ place, role }) => ({ place, role })),
		byHand,
		others: await othersIn(captain, person, session, root),
		above: above.map(({ name }) => name),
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
		/** Looks from now on: a captain was just allowed some. */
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

		/** Settles captain `captain` as soon as who has a role in its place, or what is in it, changes. */
		const watch = (captain: WorkspaceId, context: Context) => {
			if (watched.has(captain)) return;
			const scope = withCancel(context);
			watched.set(captain, () => scope.cancel());
			void runtime.value.host
				.root(async (root) => {
					const place = await root.get(Workspace, { workspace: captain });
					const list = await root.get(ShareList, { workspace: captain, thing: "" } as never);
					const things = (await root.get(ThingsList, { workspace: captain, kind: "", from: "here" } as never))
						.list;
					const { rows } = await until(things, () => true, root);
					// Who may open one document alone stands in no list but its own.
					const own = await Promise.all(
						rows.map(async ({ thing }) => (await root.get(ShareList, { workspace: captain, thing })).list),
					);
					const over = Promise.withResolvers<void>();
					// Another document: the next look watches it too.
					const known = rows.map(({ thing }) => thing).join();
					const again = await things.watch(root);
					again.start(async () => {
						const now = await until(things, () => true, root);
						if (now.rows.map(({ thing }) => thing).join() !== known) over.resolve();
					});
					for (const value of [list.list, place.children, place.info, ...own]) {
						const watching = await value.watch(root);
						watching.start(async (call) => {
							if (call.kind !== "value") over.resolve();
							await settled(captain, context);
						});
					}
					await Promise.race([over.promise, untilAborted(root)]);
				}, scope.context)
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
