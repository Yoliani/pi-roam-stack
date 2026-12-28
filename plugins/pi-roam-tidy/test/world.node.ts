// What a page test does in the test's process, on the case's server.
import { mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	BACKGROUND_CONTEXT as context,
	epochOf,
	MyMarks,
	type PersonId,
	type RequestId,
	type SessionId,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, setRowFacts, Things } from "@earendil-works/pi-roam/v1/server";
import { ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { agentAsks, caseServer, ids } from "@earendil-works/pi-roam/v1/testing";
import { Proposal } from "../proposal.ts";
import { PINNED } from "../selections.ts";
import { SNOOZED, TERMS } from "../snoozes.ts";
import { TidyStore } from "../store.ts";

const DAY = 24 * 60 * 60_000;

export async function makeProject(workspace: WorkspaceId, person: PersonId, name: string): Promise<WorkspaceId> {
	const folder = ids.folder(await realpath(await mkdtemp(join(tmpdir(), "tidy-project-"))));
	return caseServer().host.root(async (ctx) => {
		const made = { workspace, name, input: { folder }, by: { kind: "person", person } as const };
		return (await makeWorkspace(await ctx.get(Things, {}), Project, made, ctx)).workspace;
	}, context);
}

/** A session in which nothing was new for `days` days; `state`: its last run failed, or its answer wasn't seen. */
export async function makeSession(
	workspace: WorkspaceId,
	person: PersonId,
	name: string,
	days: number,
	state: "" | "failed" | "unseen" | "working" | "pinned" = "",
): Promise<SessionId> {
	return caseServer().host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const made = { workspace, name, input: { model: null }, by: { kind: "person", person } as const };
		// Really that old: its worker, once started, says when it was made.
		const real = Date.now;
		const touchedAt = epochOf(real() - days * DAY);
		Date.now = () => touchedAt;
		const row = await makeWorkspace(things, SessionWorkspace, made, ctx)
			.then(({ workspace: at }) => at)
			.finally(() => {
				Date.now = real;
			});
		if (state === "pinned")
			await caseServer().host.root(
				async (own) => (await own.get(MyMarks, {})).set({ workspace: row, row, mark: PINNED, value: true }, own),
				ctx,
				{ principal: { kind: "person", person, name: "Ana" } },
			);
		if (state === "" || state === "pinned") return sessionOf(row);
		await setRowFacts(
			things,
			SessionWorkspace,
			{
				row,
				touchedAt,
				attention: state === "failed" || state === "working" ? state : "none",
				summary: {
					run: state === "failed" ? "failed" : state === "working" ? "busy" : "idle",
					busy: state === "working" ? 1 : 0,
					answeredAt: state === "unseen" ? touchedAt : epochOf(0),
					main: ROOT_MAIN,
				},
			},
			ctx,
		);
		return sessionOf(row);
	}, context);
}

/** Snoozes `session` for `person` as the Machines sidebar does; `terms`: until when, or that it is back. */
export async function snooze(session: SessionId, person: PersonId, terms: object): Promise<void> {
	const row = session as string as WorkspaceId;
	await caseServer().host.root(
		async (ctx) => {
			const marks = await ctx.get(MyMarks, {});
			await marks.set({ workspace: row, row, mark: TERMS, value: JSON.stringify(terms) }, ctx);
			await marks.set({ workspace: row, row, mark: SNOOZED, value: true }, ctx);
		},
		context,
		{ principal: { kind: "person", person, name: "Ana" } },
	);
}

export async function isArchived(session: SessionId): Promise<boolean | undefined> {
	return caseServer().host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		return (await things.archivedOf({ workspaces: [session as string as WorkspaceId] }, ctx))[0]?.archived;
	}, context);
}

export async function propose(from: SessionId, sessions: SessionId[]): Promise<RequestId> {
	return agentAsks(caseServer().host, from, Proposal, { input: { sessions }, why: "You asked me to tidy." }, context);
}

export async function ruleOf(person: PersonId) {
	return caseServer().host.root(async (ctx) => {
		const row = await (await ctx.get(TidyStore, {})).rule({ person }, ctx);
		return row === null ? null : { isOn: row.isOn, days: row.days, places: row.places };
	}, context);
}
