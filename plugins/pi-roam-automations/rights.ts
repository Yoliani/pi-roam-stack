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
	type PersonId,
	type PiRoamPrincipal,
	type SessionId,
	ShareList,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { OwnerAccess, SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import { machineAnswer, machineAvailable, placedLocation } from "@earendil-works/pi-roam/v1/server/environments";
import { listOffers } from "@earendil-works/pi-roam/v1/server/providers";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { type LocationChoice, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { messages } from "./messages.ts";
import type { Command, Lost, Owner, Target } from "./own.ts";
import type { StoredCommand, StoredTarget } from "./store.ts";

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

/** Whether `person` is an owner of this Pi now, as Pull requests asks before it reads GitHub with the owner's `gh`. */
export async function isOwner(person: PersonId, root: Root): Promise<boolean> {
	if (person === "") return false;
	const access = await root.get(OwnerAccess, { callerKey: keyOf({ kind: "person", person }) });
	return until(access.owner, () => true, root);
}

/** Whether `workspace` is there: `""`, or what became of it. */
export async function standing(workspace: WorkspaceId | SessionId, root: Root): Promise<"" | "Gone" | "Archived"> {
	// Cast: a session is a workspace, by the same id.
	const workspaces = [workspace as unknown as WorkspaceId];
	const [found] = await (await root.get(Things, {})).archivedOf({ workspaces }, root);
	return found === undefined ? "Gone" : found.archived ? "Archived" : "";
}

/**
 * The person who made session `session`, as far as that is certain; `undefined`: an agent, a plugin or a run did, or it
 * can't be told. Pi writes a maker's role as it makes the session, and no role given later is marked as that. It has to
 * be the session's own (`from`), not one of a place above. An owner's roles are shown as the owner's, so of a session
 * they made themselves nothing certain is known.
 */
export async function makerOf(session: SessionId, root: Root): Promise<PersonId | undefined> {
	const list = await root.get(ShareList, { workspace: session as unknown as WorkspaceId, thing: "" as never });
	const { rows } = await until(list.list, () => true, root);
	const maker = rows.find(({ by, from }) => from === null && by.kind === "system" && by.as === "maker");
	return maker?.party.kind === "person" ? maker.party.person : undefined;
}

/** The place an automation's machine is reached and judged through: that of its new sessions, or the session it wakes. */
export const placeOf = (target: StoredTarget): WorkspaceId =>
	// Cast: a session is a workspace, by the same id.
	target.kind === "new" ? target.place : (target.session as unknown as WorkspaceId);

/**
 * Whether `owner` may run commands on `machine` through place `at` now: a person with Use of it there, as Pi asks before
 * they open a terminal on it or type in one. What agents set runs none.
 */
export async function mayCommand(owner: Owner, at: WorkspaceId, machine: MachineId, root: Root): Promise<boolean> {
	if (owner.kind !== "person") return false;
	const things = await root.get(Things, {});
	return machineAvailable(owner, await machineAnswer(things, at, machine, owner, root));
}

/** What keeps `owner` from running at `target`, `command` first if there is one, now; `""`: nothing. `root` is the server's. */
export async function lostAt(
	owner: Owner,
	target: StoredTarget,
	root: Root,
	command?: StoredCommand,
): Promise<"" | Lost> {
	const lost = await lostTarget(owner, target, root);
	if (lost !== "" || command === undefined) return lost;
	return (await mayCommand(owner, placeOf(target), command.location.machine, root)) ? "" : "commandAccess";
}

async function lostTarget(owner: Owner, target: StoredTarget, root: Root): Promise<"" | Lost> {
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
	// What it leaves to the place is judged as the place says it now: Pi would work elsewhere without a word.
	const usual =
		target.location === null || target.model === null ? await nearestDefaults(target.place, root) : undefined;
	const location = target.location ?? usual?.location ?? null;
	if (location !== null) {
		const machine = location.kind === "folder" ? location.location.machine : location.machine;
		const use = await machineAnswer(things, target.place, machine, owner, root);
		if (!machineAvailable(owner, use)) return "machineAccess";
	}
	const model = target.model ?? usual?.model ?? null;
	if (model === null) return "";
	const models = await root.get(SessionModels, { workspace: target.place, agents: "new" });
	return (await listOffers(models, model, root)) ? "" : "modelGone";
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
	modelGone: messages.message("lost", "modelGone"),
	notOwner: messages.message("lost", "notOwner"),
	commandAccess: messages.message("lost", "commandAccess"),
};

/** `command` as `owner` may have it stored, to run through place `at`: its folder as the machine spells it. */
export async function placedCommand(
	owner: Owner,
	at: WorkspaceId,
	command: Command,
	root: Root,
): Promise<StoredCommand> {
	const { location, wakes } = command;
	await checkCommand(owner, at, location.machine, root);
	const line = command.line.trim();
	if (line === "" || (wakes === "shows" && command.text === ""))
		throw invalid("args", "automations: the command, or the text to look for, is empty");
	const text = wakes === "shows" ? command.text : "";
	return { ...command, line, text, location: await placedLocation(at, location, root) };
}

/** Refused unless `owner` may run commands on `machine` through place `at` now. */
export async function checkCommand(owner: Owner, at: WorkspaceId, machine: MachineId, root: Root): Promise<void> {
	if (!(await mayCommand(owner, at, machine, root)))
		throw forbidden("automations: its command can't run there (commandAccess)", {
			message: LOST_WORDS.commandAccess,
		});
}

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
	const stored: LocationChoice | null =
		location?.kind === "folder"
			? { kind: "folder", location: await placedLocation(place, location.location, root) }
			: location;
	return { kind: "new", place, model, location: stored };
}
