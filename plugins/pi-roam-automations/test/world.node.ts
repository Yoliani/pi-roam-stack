// What a page test does in the test's process, on the case's server: places, sessions and models, an agent's proposal
// as its tool raises it, and runs brought to their end without a model.
import { mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	BACKGROUND_CONTEXT as context,
	epochNow,
	type PersonId,
	type RequestId,
	type SessionId,
	sessionOf,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { agentAsks, caseServer, ids, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import type { AutomationId, Draft } from "../own.ts";
import { Proposal } from "../proposal.ts";
import { AutomationStore } from "../store.ts";

export async function makeProject(workspace: WorkspaceId, person: PersonId): Promise<WorkspaceId> {
	const folder = ids.folder(await realpath(await mkdtemp(join(tmpdir(), "automations-project-"))));
	return caseServer().host.root(async (ctx) => {
		const by = { kind: "person", person } as const;
		const made = { workspace, name: "Webshop", input: { folder }, by };
		return (await makeWorkspace(await ctx.get(Things, {}), Project, made, ctx)).workspace;
	}, context);
}

export async function makeSession(workspace: WorkspaceId, person: PersonId, name: string): Promise<SessionId> {
	return caseServer().host.root(async (ctx) => {
		const by = { kind: "person", person } as const;
		const made = { workspace, name, input: {}, by };
		return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace);
	}, context);
}

/** An automation of `person`'s, straight in the store. */
export async function addAutomation(person: PersonId, draft: Draft): Promise<AutomationId> {
	return caseServer().host.root(async (ctx) => {
		const store = await ctx.get(AutomationStore, {});
		const owner = { kind: "person", person } as const;
		const row = await store.add(
			{ ...draft, target: draft.target as never, owner, maker: "" as never, request: "", now: epochNow() },
			ctx,
		);
		return row.automation;
	}, context);
}

/** A run of `automation` in session `session`, which ended failed or waits for an answer. */
export async function addRun(automation: AutomationId, session: SessionId, state: "failed" | "waiting"): Promise<void> {
	await caseServer().host.root(async (ctx) => {
		const store = await ctx.get(AutomationStore, {});
		const run = await store.claimNow({ automation, now: epochNow() }, ctx);
		await store.sending({ run, session, conversation: "1" as never, born: false, now: epochNow() }, ctx);
		if (state === "waiting") await store.going({ run, state, answer: "I asked.", model: "m" }, ctx);
		else
			await store.end(
				{ run, state, why: "model", detail: "overloaded", answer: "", model: "m", pause: "", now: epochNow() },
				ctx,
			);
	}, context);
}

/** What the store has of `person`'s automations. */
export async function stored(person: PersonId) {
	return caseServer().host.root(async (ctx) => {
		const rows = await (await ctx.get(AutomationStore, {})).ofOwner({ owner: { kind: "person", person } }, ctx);
		return rows.map(({ name, task, when, target, archive, paused, request }) => ({
			name,
			task,
			when,
			target,
			archive,
			paused,
			request,
		}));
	}, context);
}

export async function propose(session: SessionId, draft: Draft): Promise<RequestId> {
	return agentAsks(caseServer().host, session, Proposal, { input: { draft }, why: "You asked." }, context);
}

/** A done run of `automation` whose session was archived (`"archived"`) or left as it asks something. */
export async function addDone(
	automation: AutomationId,
	session: SessionId,
	home: WorkspaceId,
	tidy: "archived" | "left",
): Promise<void> {
	await caseServer().host.root(async (ctx) => {
		const store = await ctx.get(AutomationStore, {});
		const run = await store.claimNow({ automation, now: epochNow() }, ctx);
		await store.sending({ run, session, conversation: "1" as never, born: false, now: epochNow() }, ctx);
		const end = { why: "", detail: "", answer: "All sent.", model: "m", pause: "" } as const;
		await store.end({ run, state: "done", ...end, now: epochNow() }, ctx);
		await store.archiving({ run }, ctx);
		if (tidy === "archived") {
			const place = withTicks(await ctx.get(Workspace, { workspace: home }), "move")!;
			await place.archiveWorkspace({ workspace: session as string as WorkspaceId, archived: true }, ctx);
		}
		await store.tidied({ run, tidy, left: tidy === "left" ? "asks" : "", home }, ctx);
	}, context);
}

export async function isArchived(session: SessionId): Promise<boolean | undefined> {
	return caseServer().host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		return (await things.archivedOf({ workspaces: [session as string as WorkspaceId] }, ctx))[0]?.archived;
	}, context);
}

/** A target that names all of its own: a folder, a provider and a level; and one in a new empty folder. */
export async function exactTarget(place: WorkspaceId, person: PersonId) {
	const folder = ids.folder(await realpath(await mkdtemp(join(tmpdir(), "automations-exact-"))));
	const machine = await caseServer().host.root(
		async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId,
		context,
	);
	const by = { kind: "person", person, name: "Ana" } as const;
	const provider = await testModelProvider(
		caseServer(),
		{ workspace: place, by, name: "Exact", script: ["Ready."] },
		context,
	);
	const target = {
		kind: "new" as const,
		place,
		location: { kind: "folder" as const, location: { machine, folder } },
		model: { provider, model: ids.model("faux-1"), thinking: "high" as const },
	};
	return {
		target,
		scratch: { ...target, location: { kind: "scratch" as const, machine }, model: null },
		provider: "Exact",
	};
}
