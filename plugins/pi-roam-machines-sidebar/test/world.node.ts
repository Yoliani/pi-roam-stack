// What the page tests need the server's process for.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
	BACKGROUND_CONTEXT,
	epochOf,
	MyMarks,
	type PersonId,
	type SessionId,
	sessionOf,
	type ThingId,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { makeWorkspace, setRowFacts, Things } from "@earendil-works/pi-roam/v1/server";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { ROOT_MAIN, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	agentAsks,
	callAnswer,
	caseServer,
	ids,
	person as newPerson,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { LastLists } from "../last-lists.ts";
import { Question } from "./other-machine/contract.ts";

/** Has `session`'s agent ask its people `question`. */
export async function ask(session: SessionId, question: string): Promise<void> {
	await agentAsks(caseServer().host, session, Question, { input: { question }, why: "To go on" }, BACKGROUND_CONTEXT);
}

/** A new folder `name` in This device's home. */
export async function folder(name: string): Promise<string> {
	const path = join(caseServer().home, name);
	await mkdir(path);
	return path;
}

/** Sets one of `person`'s preferences, as their settings do. */
export async function prefer(person: PersonId, key: string, value: unknown): Promise<void> {
	await caseServer().host.root(
		async (ctx) => (await ctx.get(MyPreferences, { key: key as never })).set({ version: 1, value }, ctx),
		BACKGROUND_CONTEXT,
		{ principal: { kind: "person", person, name: "Ana" } },
	);
}

/** A new folder `name` in This device's home, a repository whose remote is `url`. */
export async function repository(name: string, url: string): Promise<string> {
	const path = await folder(name);
	await mkdir(join(path, ".git"));
	await writeFile(join(path, ".git/config"), `[remote "origin"]\n\turl = ${url}\n`);
	return path;
}

/** Archives `session`, or whatever it is, once Pi has set it up. */
export async function archive(workspace: WorkspaceId, parent: WorkspaceId): Promise<void> {
	await caseServer().host.root(async (ctx) => {
		const place = withTicks(await ctx.get(Workspace, { workspace: parent }), "move")!;
		for (let tries = 0; ; tries++) {
			try {
				return void (await place.archiveWorkspace({ workspace, archived: true }, ctx));
			} catch (error) {
				if (tries === 50) throw error;
				await new Promise((done) => setTimeout(done, 100));
			}
		}
	}, BACKGROUND_CONTEXT);
}

export async function isArchived(workspace: WorkspaceId): Promise<boolean | undefined> {
	return caseServer().host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		return (await things.archivedOf({ workspaces: [workspace] }, ctx))[0]?.archived;
	}, BACKGROUND_CONTEXT);
}

export async function removeThing(thing: string): Promise<void> {
	await caseServer().host.root(
		async (ctx) => (await ctx.get(Things, {})).remove({ thing: thing as ThingId }, ctx),
		BACKGROUND_CONTEXT,
	);
}

/** What the server has kept of `machine`'s Pi. */
export async function stored(machine: string) {
	return caseServer().host.root(
		async (ctx) => (await ctx.get(LastLists, {})).last({ machine: machine as never }, ctx),
		BACKGROUND_CONTEXT,
	);
}

/** A model for the sessions below `workspace`, which answers "Done.". */
export async function model(workspace: WorkspaceId, person: PersonId): Promise<void> {
	const by = { kind: "person", person, name: "Ana" } as const;
	await testModelProvider(caseServer(), { workspace, by, name: "Scripted", script: ["Done."] }, BACKGROUND_CONTEXT);
}

/** A new session in `workspace` whose agent runs a command that lasts, as a model that asks for one would. */
export async function busySession(workspace: WorkspaceId, person: PersonId, name: string): Promise<SessionId> {
	const by = { kind: "person", person } as const;
	const script = [callAnswer("bash", { command: "sleep 20" })];
	const provider = await testModelProvider(
		caseServer(),
		{ workspace, by: { ...by, name: "Ana" }, name, script },
		BACKGROUND_CONTEXT,
	);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" as const };
	return caseServer().host.root(async (ctx) => {
		const made = { workspace, name, input: { model }, by };
		const things = await ctx.get(Things, {});
		const session = sessionOf((await makeWorkspace(things, SessionWorkspace, made as never, ctx)).workspace);
		const control = await ctx.get(SessionControl, { session });
		await control.send({ text: "Go", author: { ...by, name: "Ana" }, requestId: "go" }, ctx);
		return session;
	}, BACKGROUND_CONTEXT);
}

/** What `person` chose for one of their preferences, as the server has it. */
export async function preferred(person: PersonId, key: string) {
	return caseServer().host.root(
		async (ctx) => {
			const mine = await ctx.get(MyPreferences, { key: key as never });
			return (await until(mine.current, () => true, ctx)).value as readonly unknown[];
		},
		BACKGROUND_CONTEXT,
		{ principal: { kind: "person", person, name: "Ana" } },
	);
}

/** Another person of this Pi. */
export async function another(name: string, places: readonly WorkspaceId[] = []): Promise<PersonId> {
	return (await newPerson(caseServer(), { name, in: [...places] }, BACKGROUND_CONTEXT)).person;
}

/** Brings back what `archive` put away. */
export async function restore(workspace: WorkspaceId, parent: WorkspaceId): Promise<void> {
	await caseServer().host.root(async (ctx) => {
		const place = withTicks(await ctx.get(Workspace, { workspace: parent }), "move")!;
		await place.archiveWorkspace({ workspace, archived: false }, ctx);
	}, BACKGROUND_CONTEXT);
}

/** What new sessions in `workspace` start with: its machine and folder, its model. */
export async function defaultsOf(workspace: WorkspaceId) {
	return caseServer().host.root((ctx) => nearestDefaults(workspace, ctx), BACKGROUND_CONTEXT);
}

/** What `person` has marked on `session`, as Pi's own store has it: the values of this plugin's marks. */
export async function marksOf(person: PersonId, session: string): Promise<unknown[]> {
	return caseServer().host.root(
		async (ctx) => {
			const place = await ctx.get(Workspace, { workspace: session as WorkspaceId });
			const { parent } = await until(place.info, () => true, ctx);
			const { children } = await ctx.get(Workspace, { workspace: parent! });
			const watch = await children.watch(ctx);
			await watch.stop();
			const row = watch.value.rows.find((each) => each.workspace === session);
			const marks = row?.presence.kind === "present" ? row.presence.marks : {};
			return Object.entries(marks).flatMap(([name, value]) => (name.startsWith("edgardo.") ? [value] : []));
		},
		BACKGROUND_CONTEXT,
		{ principal: { kind: "person", person, name: "Ana" } },
	);
}

/** Sets a mark of `person` on `session`, as another of their devices does. */
export async function setMark(person: PersonId, session: string, mark: string, value: unknown): Promise<void> {
	const row = session as WorkspaceId;
	await caseServer().host.root(
		async (ctx) => (await ctx.get(MyMarks, {})).set({ workspace: row, row, mark, value }, ctx),
		BACKGROUND_CONTEXT,
		{ principal: { kind: "person", person, name: "Ana" } },
	);
}

/** Says of `session` what its worker would: that it works, failed, or answered. */
export async function facts(
	session: SessionId,
	now: { attention?: "none" | "working" | "failed"; answeredAt?: number; touchedAt?: number; reason?: string },
): Promise<void> {
	const { attention = "none", answeredAt = 0, touchedAt = Date.now(), reason } = now;
	const run = attention === "working" ? "busy" : attention === "failed" ? "failed" : "idle";
	const why = reason === undefined ? {} : { reason };
	const summary = { run, busy: Number(run === "busy"), answeredAt: epochOf(answeredAt), main: ROOT_MAIN, ...why };
	await caseServer().host.root(async (ctx) => {
		const row = { row: session, touchedAt: epochOf(touchedAt), attention, summary };
		await setRowFacts(await ctx.get(Things, {}), SessionWorkspace, row as never, ctx);
	}, BACKGROUND_CONTEXT);
}
