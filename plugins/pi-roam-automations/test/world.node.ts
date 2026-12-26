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
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { agentAsks, caseServer, ids } from "@earendil-works/pi-roam/v1/testing";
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
			{ ...draft, target: draft.target as never, owner, request: "", now: epochNow() },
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
		await store.sending({ run, session, conversation: "1" as never, now: epochNow() }, ctx);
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
		return rows.map(({ name, task, when, target, paused, request }) => ({
			name,
			task,
			when,
			target,
			paused,
			request,
		}));
	}, context);
}

export async function propose(session: SessionId, draft: Draft): Promise<RequestId> {
	return agentAsks(caseServer().host, session, Proposal, { input: { draft }, why: "You asked." }, context);
}
