// The captain's place on the server. Its make is one commit: the place, its fixed Session defaults (the machine, folder
// and model its chat and its crew start with) and its fixed crew thing, whose own `making` writes the captain's row.
// Its documents, its chat and the first message come after that commit (`made`), which Pi retries until it succeeds,
// so each step finds what an earlier try already made.

import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	type Caller,
	type Ctx,
	contribute,
	type FacetHost,
	forbidden,
	isChordError,
	type PiRoamPrincipal,
	reportError,
	sessionOf,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import {
	callerOf,
	makeThing,
	makeWorkspace,
	OneThing,
	type Requirement,
	ServerRuntime,
	setRowFacts,
	Things,
	workspaceServer,
} from "@earendil-works/pi-roam/v1/server";
import {
	checkMachine,
	machineAnswer,
	machineTick,
	placedLocation,
} from "@earendil-works/pi-roam/v1/server/environments";
import { modelOfferedCheck, nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import {
	type LocationChoice,
	type LocationChoiceInputOrNull,
	type SessionDefaults,
	SessionDefaultsKind,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import { endAll } from "./access.ts";
import { Captain, type CaptainSummary, CrewKind, type Files } from "./contract.ts";
import { onSession } from "./control.ts";
import { decisionsOf } from "./decisions.ts";
import { openIn } from "./goals.ts";
import { nameOf, sessionsIn } from "./members.ts";
import { messages } from "./messages.ts";
import { CAPTAINS, captainsPlugin } from "./plugin.ts";
import { archive } from "./starts.ts";
import { type CaptainRow, CaptainStore, GOALS_SHOWN } from "./store.ts";
import { DOCUMENTS, greeting } from "./texts.ts";

/** Serves the captain workspace kind on `host`. */
export function serveCaptain(host: FacetHost<PiRoamPrincipal>): void {
	let runtime: { readonly value: ServerRuntime };
	// A registry is read from an object's `self`.
	contribute(host, captainsPlugin.id("server-host"), (self) => {
		runtime = self.registry(ServerRuntime);
	});
	// Those from before 0.12.0 get their Decisions with the first start of this version.
	contribute(host, captainsPlugin.id("decisions-made"), (self) => {
		const store = self.get(CaptainStore, {});
		self.onLive(async (ctx) => {
			for (const captain of await store.withoutDecisions({}, ctx))
				await runtime.value.host
					.root((root) => decisionsOf(captain, CAPTAINS, root), ctx)
					.catch((error) => {
						// Archived, it gets them at the first start or decision after its restore.
						if (!isChordError(error, "forbidden") && !isChordError(error, "gone"))
							reportError(`captains: ${captain} has no Decisions yet`, error, ctx);
					});
		});
	});
	workspaceServer(host, Captain, {
		making: async ({ parent, name, input, by }, ctx) => {
			const above = await nearestDefaults(parent, ctx);
			const caller = callerOf(by);
			if (input.access !== undefined && by.kind !== "person")
				throw forbidden("captains: only a person gives a captain access outside its place", {
					message: messages.message("accessPeopleOnly"),
				});
			const requires: Requirement[] = [];
			const location =
				input.location === undefined
					? above.location
					: await chosenLocation(parent, input.location, caller, requires, ctx);
			const model = input.model === undefined ? above.model : input.model;
			if (model !== null) requires.push(modelOfferedCheck(parent, model));
			// Shared within the captain's place: the crew's access is the captain's.
			const defaults: SessionDefaults = { model, location, shared: true, opensWith: null };
			return {
				// With access, nobody from above is let in from the first commit on.
				private: input.access !== undefined || (input.private ?? false),
				requires,
				things: [
					{ kind: SessionDefaultsKind, name: "Session defaults", input: { defaults }, fixed: true },
					{
						kind: CrewKind,
						name: "Crew",
						input: {
							name,
							purpose: input.purpose ?? "",
							face: input.face ?? "",
							...(input.access !== undefined && by.kind === "person"
								? { wish: { person: by.person, access: input.access } }
								: {}),
						},
						fixed: true,
					},
				],
			};
		},
		made: async ({ workspace: captain, by }, ctx) => {
			const store = await ctx.get(CaptainStore, {});
			const things = await ctx.get(Things, {});
			const row = await store.of({ captain }, ctx);
			if (row === null) return;
			const document = async (file: keyof Files) => {
				const { name, markdown } = DOCUMENTS[file];
				const key = `${captainsPlugin.name}:${captain}:${file}`;
				const made = { workspace: captain, name, input: { markdown }, by, key };
				return (await makeThing(things, DocumentKind, made, ctx)).thing;
			};
			// A captain made already keeps the documents it has: one a person deleted stays deleted.
			const files = row.files ?? {
				rules: await document("rules"),
				crewRules: await document("crewRules"),
				plan: await document("plan"),
			};
			const session = row.session === "" ? await chatOf(row, ctx) : row.session;
			await store.setMade({ captain, session, files }, ctx);
			await decisionsOf(captain, by, ctx);
			await publish(captain, ctx);
			if (row.greeted) return;
			if (row.purpose.trim() !== "")
				await onSession(runtime.value.host, session, ctx, (control, own) =>
					control.send({ text: greeting(row.purpose), author: CAPTAINS, requestId: `greeting:${captain}` }, own),
				);
			await store.setGreeted({ captain }, ctx);
		},
	});
}

/** The captain's own chat: the one an earlier try made (nothing else is in the place yet), else a new session. */
async function chatOf({ captain, name }: CaptainRow, ctx: Ctx<PiRoamPrincipal>) {
	const [made] = await sessionsIn(captain, ctx);
	return made === undefined ? makeChat(captain, name, ctx) : made.session;
}

async function makeChat(captain: WorkspaceId, name: string, ctx: Ctx<PiRoamPrincipal>): Promise<SessionId> {
	const things = await ctx.get(Things, {});
	const { workspace } = await makeWorkspace(
		things,
		SessionWorkspace,
		{ workspace: captain, name, input: {}, by: CAPTAINS },
		ctx,
	);
	return sessionOf(workspace);
}

/**
 * Gives captain `captain` a new chat in place of one that was deleted or moved away; it keeps its crew, documents,
 * face and limit. Refused while its chat is there, or is archived: that one is to be restored. `ctx` is the server's.
 */
export async function renewChat(captain: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const store = await ctx.get(CaptainStore, {});
	const row = await store.of({ captain }, ctx);
	if (row === null || row.session === "" || row.files === null)
		throw forbidden("captains: this captain is still being made", { message: messages.message("starting") });
	const { session: before, files } = row;
	if ((await sessionsIn(captain, ctx)).some(({ session }) => session === before))
		throw forbidden("captains: this captain has its chat", { message: messages.message("hasChat") });
	const [found] = await (await ctx.get(Things, {})).archivedOf({ workspaces: [before] }, ctx);
	if (found?.archived === true)
		throw forbidden("captains: this captain's chat is archived", { message: messages.message("chatArchived") });
	// Moved away, the old one would keep what was given to this captain. The new one has nothing until a person gives it.
	await endAll(captain, "chat", ctx);
	const session = await makeChat(captain, await nameOf(captain, ctx), ctx);
	try {
		await store.setMade({ captain, session, files }, ctx);
	} catch (error) {
		// Else it would stay behind as one of the crew.
		await archive(captain, session, ctx);
		throw error;
	}
	await publish(captain, ctx);
}

/** Publishes what lists show of captain `captain`, as stored now. */
export async function publish(captain: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	const store = await ctx.get(CaptainStore, {});
	const row = await store.of({ captain }, ctx);
	if (row === null) return;
	const { session, about, face, crew } = row;
	const { proposed } = openIn((await store.goals.ofCrew.page({ crew }, GOALS_SHOWN, ctx)).items);
	const proposal = proposed?.terms.title ?? "";
	const summary: CaptainSummary = { session: session === "" ? null : session, about, face, proposal };
	await setRowFacts(await ctx.get(Things, {}), Captain, { row: captain, summary }, ctx);
}

/**
 * `asked` as the captain's defaults store it, its folder placed on its machine. The maker must be let work on that
 * machine, now and at the commit (`requires`); server code may name any.
 */
async function chosenLocation(
	parent: WorkspaceId,
	asked: LocationChoiceInputOrNull,
	caller: Caller,
	requires: Requirement[],
	ctx: Ctx<PiRoamPrincipal>,
): Promise<LocationChoice> {
	const machine =
		asked === null ? await thisDevice(ctx) : asked.kind === "folder" ? asked.location.machine : asked.machine;
	const tick = machineTick(caller);
	if (tick !== undefined) {
		checkMachine(machine, caller, await machineAnswer(await ctx.get(Things, {}), parent, machine, caller, ctx));
		requires.push({ kind: "answer", workspace: parent, thing: machine, caller, tick });
	}
	return asked?.kind === "folder"
		? { kind: "folder", location: await placedLocation(parent, asked.location, ctx) }
		: { kind: "scratch", machine };
}

async function thisDevice(ctx: Ctx<PiRoamPrincipal>): Promise<MachineId> {
	const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
	if (device === "") throw forbidden("captains: no machine to work on", { message: messages.message("noMachine") });
	// Cast: This device's one thing is a machine.
	return device as MachineId;
}
