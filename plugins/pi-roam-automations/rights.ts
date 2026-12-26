// What an automation may do: only what the one it acts for may do now. A person's wakes a session they may write to, or
// starts one where they may make one, on a machine they may use; a session's agents' wakes that session alone. Asked
// when it is made or changed, and again at every run.

import {
	type CallerKey,
	type Ctx,
	callerKeyOf,
	forbidden,
	invalid,
	type MessageData,
	type PiRoamPrincipal,
	type SessionId,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import { machineAnswer, machineAvailable, placedLocation } from "@earendil-works/pi-roam/v1/server/environments";
import { modelOfferedCheck } from "@earendil-works/pi-roam/v1/server/sessions";
import { type LocationChoice, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { messages } from "./messages.ts";
import type { Lost, Owner, Target } from "./own.ts";
import type { StoredTarget } from "./store.ts";

type Root = Ctx<PiRoamPrincipal>;

const keyOf = (owner: Owner): CallerKey => callerKeyOf(owner);

/** Whether the person or agents of `owner` may read session `session`, and write to it. */
export async function accessTo(
	owner: Owner,
	session: SessionId,
	root: Root,
): Promise<{ read: boolean; send: boolean }> {
	if (owner.kind === "agent") return { read: owner.session === session, send: owner.session === session };
	const access = await root.get(SessionAccess, { session, callerKey: keyOf(owner) });
	const answer = await until(access.answer, () => true, root);
	return { read: answer?.ticks.includes("read") === true, send: answer?.ticks.includes("send") === true };
}

/** Whether `workspace` is there: `""`, or what became of it. */
async function standing(workspace: WorkspaceId, root: Root): Promise<"" | "Gone" | "Archived"> {
	const [found] = await (await root.get(Things, {})).archivedOf({ workspaces: [workspace] }, root);
	return found === undefined ? "Gone" : found.archived ? "Archived" : "";
}

/** What keeps `owner` from running at `target` now; `""`: nothing. `root` is the server's. */
export async function lostAt(owner: Owner, target: StoredTarget, root: Root): Promise<"" | Lost> {
	if (target.kind === "session") {
		// Cast: a session is a workspace, by the same id.
		const at = await standing(target.session as unknown as WorkspaceId, root);
		if (at !== "") return `session${at}`;
		return (await accessTo(owner, target.session, root)).send ? "" : "sessionAccess";
	}
	const at = await standing(target.place, root);
	if (at !== "") return `place${at}`;
	// An agent starts no sessions: it has a person approve that, whose automation it then is.
	if (owner.kind === "agent") return "placeAccess";
	const things = await root.get(Things, {});
	const answer = await things.answerOf(
		{ workspace: target.place, thing: target.place, callerKey: keyOf(owner) },
		root,
	);
	if (answer?.makes?.includes(SessionWorkspace.name) !== true) return "placeAccess";
	if (target.location === null) return "";
	const machine = target.location.kind === "folder" ? target.location.location.machine : target.location.machine;
	const use = await machineAnswer(things, target.place, machine, owner, root);
	return machineAvailable(owner, use) ? "" : "machineAccess";
}

/** The place session `session` stands in now, if `owner` may archive it there; `undefined`: they may not. */
export async function archivesFrom(owner: Owner, session: SessionId, root: Root): Promise<WorkspaceId | undefined> {
	// Cast: a session is a workspace, by the same id.
	const place = await root.get(Workspace, { workspace: session as unknown as WorkspaceId });
	const { parent } = await until(place.info, () => true, root);
	if (parent === null) return undefined;
	const things = await root.get(Things, {});
	const answer = await things.answerOf({ workspace: parent, thing: parent, callerKey: keyOf(owner) }, root);
	return answer?.ticks.includes("move") === true ? parent : undefined;
}

/**
 * Whether `owner` may still read what was said in session `session`, archived in `home`: nobody has a right in an
 * archived session itself, so it is the right to its place that counts, for whom it was made.
 */
export async function readsArchived(owner: Owner, session: SessionId, home: WorkspaceId, root: Root): Promise<boolean> {
	if ((await standing(session as unknown as WorkspaceId, root)) !== "Archived") return false;
	const things = await root.get(Things, {});
	return (await things.answerOf({ workspace: home, thing: home, callerKey: keyOf(owner) }, root)) !== null;
}

const LOST_WORDS: Record<Lost, MessageData> = {
	sessionGone: messages.message("lost", "sessionGone"),
	sessionArchived: messages.message("lost", "sessionArchived"),
	sessionAccess: messages.message("lost", "sessionAccess"),
	placeGone: messages.message("lost", "placeGone"),
	placeArchived: messages.message("lost", "placeArchived"),
	placeAccess: messages.message("lost", "placeAccess"),
	machineAccess: messages.message("lost", "machineAccess"),
};

/** `target` as `owner` may have it stored: refused where they can't run there now, its folder as the machine spells it. */
export async function placed(owner: Owner, target: Target, root: Root): Promise<StoredTarget> {
	if (owner.kind === "agent" && (target.kind !== "session" || target.session !== owner.session))
		throw forbidden("automations: a session's own automation only wakes that session", {
			message: messages.message("ownSessionOnly"),
		});
	// Cast: judged by its machine alone, before the folder is placed.
	const lost = await lostAt(owner, target as StoredTarget, root);
	if (lost !== "") throw forbidden(`automations: it can't run there (${lost})`, { message: LOST_WORDS[lost] });
	if (target.kind === "session") return target;
	const { place, model, location } = target;
	if (model !== null) {
		const offered = modelOfferedCheck(place, model);
		if (offered.kind !== "check") throw invalid("args", "automations: the model can't be checked");
		await offered.check(root);
	}
	const stored: LocationChoice | null =
		location?.kind === "folder"
			? { kind: "folder", location: await placedLocation(place, location.location, root) }
			: location;
	return { kind: "new", place, model, location: stored };
}
