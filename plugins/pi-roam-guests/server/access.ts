// Who may do what, asked of Pi's own roles. A guest has none: it is a thing, and answers only where a person who may
// both use it and write in that chat called it. Only while a switch is on that needs more is it also a person, whose
// Editor role in its project a group of its own holds; without the group all of that is gone.
// The group and the person are adapted from Igor Warzocha's Guests (MIT, see LICENSE).

import {
	type CallerKey,
	Group,
	type GroupId,
	type PersonId,
	PI_WORKSPACE,
	type SessionId,
	type ThingId,
	ThingPlace,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { callerKey, People, SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import { type GuestsContext, guestsPlugin } from "../plugin.ts";
import type { Guest } from "./../state.ts";

/** A session is a workspace with the same id. */
export const placeOf = (session: SessionId) => session as unknown as WorkspaceId;

export const keyOf = (person: PersonId): CallerKey => callerKey({ kind: "person", person, name: "" });

/** Whether `person` may read or write in a chat. */
export async function mayIn(person: PersonId, what: "read" | "send", session: SessionId, root: GuestsContext) {
	const { answer } = await root.get(SessionAccess, { session, callerKey: keyOf(person) });
	return (await until(answer, () => true, root))?.ticks.includes(what) ?? false;
}

/** Whether `person` may call this guest. */
export async function mayCall(person: PersonId, guest: ThingId, root: GuestsContext): Promise<boolean> {
	const workspace = await livesIn(guest, root);
	if (workspace === undefined) return false;
	const things = await root.get(Things, {});
	const answer = await things.answerOf({ workspace, thing: guest, callerKey: keyOf(person) }, root);
	return answer?.ticks.includes("call") ?? false;
}

/** Where the guest's settings are now; `undefined` while that is archived or gone. */
export async function livesIn(guest: ThingId, root: GuestsContext): Promise<WorkspaceId | undefined> {
	const place = await root.get(ThingPlace, { thing: guest }).catch(() => undefined);
	if (place === undefined) return undefined;
	const workspace = await until(place.workspace, () => true, root);
	return workspace !== null && (await isLive(workspace, root)) ? workspace : undefined;
}

/** False when the place is archived or gone. */
export async function isLive(workspace: WorkspaceId, root: GuestsContext): Promise<boolean> {
	const [state] = await (await root.get(Things, {})).archivedOf({ workspaces: [workspace] }, root);
	return state !== undefined && !state.archived;
}

/** Whether a caller may give roles where the guest lives, which a wide switch does: `own` is a context as them. */
export async function mayShare(guest: ThingId, root: GuestsContext, own: GuestsContext): Promise<boolean> {
	const workspace = await livesIn(guest, root);
	if (workspace === undefined) return false;
	const place = await own.get(Workspace, { workspace });
	await until(place.state, () => true, own);
	return withTicks(place, "share") !== undefined;
}

const rosterOf = (guest: ThingId) => ({ plugin: guestsPlugin.name, provider: "guests", scope: guest });

/** Makes the guest an Editor where it lives now. */
export async function admit({ guest, name }: Pick<Guest, "guest" | "name">, root: GuestsContext) {
	const place = await livesIn(guest, root);
	if (place === undefined) throw new Error("guests: its project is archived");
	const people = await root.get(People, {});
	const members = [{ subject: guest, name }];
	const [row] = await people.syncPluginPeople({ source: rosterOf(guest), members }, root);
	if (row === undefined) throw new Error("guests: no person was made");
	const at = withTicks(await root.get(Workspace, { workspace: place }), "share");
	if (at === undefined) throw new Error("guests: no role can be given here");
	const group = await at.makeGroup({ name }, root);
	try {
		await (await root.get(Group, { group })).addMember?.({ person: row.person }, root);
		await at.setRole({ party: { kind: "group", group }, role: "editor" }, root);
	} catch (error) {
		await dropGroup(group, root);
		throw error;
	}
	return { person: row.person, group, place };
}

/** Takes all of it away again. Safe to repeat. */
export async function dismiss({ guest, access }: Pick<Guest, "guest" | "access">, root: GuestsContext): Promise<void> {
	if (access !== null) await dropGroup(access.group, root);
	await (await root.get(People, {})).syncPluginPeople({ source: rosterOf(guest), members: [] }, root);
}

/** From the top, which also reaches an archived place's. */
export async function dropGroup(group: GroupId, root: GuestsContext): Promise<void> {
	if ((await root.get(Group, { group }).catch(() => undefined)) === undefined) return;
	const top = withTicks(await root.get(Workspace, { workspace: PI_WORKSPACE }), "share");
	await top?.removeGroup({ group }, root);
}
