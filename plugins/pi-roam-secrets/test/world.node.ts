// What a page test does in the test's process, on the case's server: the owner's keys, a project with a session, and
// what that session's agent asks for.
import { mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	BACKGROUND_CONTEXT as context,
	type RequestId,
	type SessionId,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { agentAsks, caseServer, ids, owner } from "@earendil-works/pi-roam/v1/testing";
import { KeyRequest } from "../contract.ts";
import { type KeyRow, OwnKeys, type Scope } from "../own.ts";

const own = async <T>(
	act: (keys: Awaited<ReturnType<typeof held>>, ctx: Parameters<typeof held>[0]) => Promise<T>,
): Promise<T> =>
	(await caseServer().client(await owner(caseServer(), context), context)).root(
		async (ctx) => act(await held(ctx), ctx),
		context,
	);
const held = (
	ctx: Parameters<Parameters<Awaited<ReturnType<ReturnType<typeof caseServer>["client"]>>["root"]>[0]>[0],
) => ctx.get(OwnKeys, {});

export async function addKey(name: string, value: string, scope: Scope, elsewhere = false): Promise<string> {
	return own(async (keys, ctx) => (await keys.add({ name, value, about: `For ${name}`, scope, elsewhere }, ctx)).key);
}

/** Every key with its value. */
export async function kept(): Promise<(Pick<KeyRow, "name" | "about" | "scope" | "elsewhere"> & { value: string })[]> {
	return own(async (keys, ctx) => {
		const all = [];
		for (const { key, name, about, scope, elsewhere } of (await until(keys.keys, () => true, ctx)).rows)
			all.push({ name, about, scope, elsewhere, value: (await keys.read({ key }, ctx)).value });
		return all;
	});
}

/** A project `name` in `workspace`, and a session in it. */
export async function makeProject(
	workspace: WorkspaceId,
	name: string,
): Promise<{ readonly project: WorkspaceId; readonly session: SessionId }> {
	const { person } = await owner(caseServer(), context);
	const folder = ids.folder(await realpath(await mkdtemp(join(tmpdir(), "secrets-project-"))));
	return caseServer().host.root(async (ctx) => {
		const by = { kind: "person", person } as const;
		const things = await ctx.get(Things, {});
		const project = (await makeWorkspace(things, Project, { workspace, name, input: { folder }, by }, ctx)).workspace;
		const made = { workspace: project, name: "Chat", input: {}, by };
		return { project, session: sessionOf((await makeWorkspace(things, SessionWorkspace, made, ctx)).workspace) };
	}, context);
}

type Asked = { readonly replaces?: boolean; readonly url?: string; readonly machine?: MachineId };

/** The agent of `session` asks for `name`, as its tool does. */
export async function ask(
	session: SessionId,
	name: string,
	{ replaces = false, ...more }: Asked = {},
): Promise<RequestId> {
	const to = [(await owner(caseServer(), context)).person];
	const input = { name, replaces, ...more };
	return agentAsks(caseServer().host, session, KeyRequest, { input, why: "Reads the payments", to } as never, context);
}
