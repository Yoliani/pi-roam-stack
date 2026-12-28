// What a page test does in the test's process, on the case's server: the owner's keys, a project with a session, and
// what that session's agent asks for.
import { rmSync } from "node:fs";
import { mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PersonId,
	type PiRoamPrincipal,
	type PluginName,
	type RequestId,
	type SessionId,
	sessionOf,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { agentAsks, caseServer, ids, owner } from "@earendil-works/pi-roam/v1/testing";
import { KeyRequest, PluginKeyRequest } from "../contract.ts";
import { type ItemRow, type KeyRow, OwnItems, OwnKeys, type Parts, type Scope } from "../own.ts";
import { KeyStore } from "../store.ts";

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

export async function addKey(name: string, value: string, scope: Scope): Promise<string> {
	return own(async (keys, ctx) => {
		const saved = await keys.add({ name, value, about: `For ${name}`, scope }, ctx);
		if (saved.kind !== "saved") throw new Error(saved.kind);
		return saved.key;
	});
}

/** Every key with its value. */
export async function kept(): Promise<(Pick<KeyRow, "name" | "about" | "scope" | "machines"> & { value: string })[]> {
	return own(async (keys, ctx) => {
		const all = [];
		for (const { key, name, about, scope, machines } of (await until(keys.keys, () => true, ctx)).rows)
			all.push({ name, about, scope, machines, value: (await keys.read({ key }, ctx)).value });
		return all;
	});
}

const asOwner = async <T>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> =>
	(await caseServer().client(await owner(caseServer(), context), context)).root(act, context);

export async function addItem(kind: ItemRow["kind"], title: string, parts: Parts): Promise<string> {
	return asOwner(async (ctx) => (await (await ctx.get(OwnItems, {})).add({ kind, title, ...parts }, ctx)).key);
}

/** Every login and note with all of it. */
export async function keptItems(): Promise<(Pick<ItemRow, "kind" | "title" | "agents"> & { parts: Parts })[]> {
	return asOwner(async (ctx) => {
		const items = await ctx.get(OwnItems, {});
		const all = [];
		for (const { key, kind, title, agents } of (await until(items.items, () => true, ctx)).rows) {
			const part = async (name: keyof Parts) => (await items.read({ key, part: name }, ctx)).value;
			const parts = {
				website: await part("website"),
				username: await part("username"),
				password: await part("password"),
				note: await part("note"),
			};
			all.push({ kind, title, agents, parts });
		}
		return all;
	});
}

/** The owner allows more for a key in another tab, as it is then. */
export async function extendKey(
	key: string,
	more: { readonly place?: WorkspaceId | null; readonly machine?: MachineId; readonly plugin?: string },
): Promise<void> {
	await own(async (keys, ctx) => keys.extend({ key, rev: (await keys.look({ key }, ctx)).rev, ...more }, ctx));
}

export async function removeKey(key: string): Promise<void> {
	await own((keys, ctx) => keys.remove({ key }, ctx));
}

export async function rescope(key: string, scope: Scope): Promise<void> {
	await own(async (keys, ctx) => keys.change({ key, rev: (await keys.look({ key }, ctx)).rev, scope }, ctx));
}

/** The same for a login or a note. */
export async function editItem(key: string, change: Partial<Parts> & { readonly title?: string }): Promise<void> {
	await asOwner(async (ctx) => {
		const items = await ctx.get(OwnItems, {});
		const { agents: _agents, ...form } = await items.form({ key }, ctx);
		const done = await items.change({ key, ...form, ...change }, ctx);
		if (done.kind !== "saved") throw new Error(done.kind);
	});
}

export async function removeItem(key: string): Promise<void> {
	await asOwner(async (ctx) => (await ctx.get(OwnItems, {})).remove({ key }, ctx));
}

export async function shareLogin(key: string, name: string, scope: Scope): Promise<void> {
	await asOwner(async (ctx) => {
		const items = await ctx.get(OwnItems, {});
		const { rev } = await items.form({ key }, ctx);
		await items.share({ key, rev, name, scope }, ctx);
	});
}

export async function allowLoginMachine(key: string, machine: MachineId): Promise<void> {
	await asOwner(async (ctx) => {
		const items = await ctx.get(OwnItems, {});
		await items.allowMachine({ key, rev: (await items.form({ key }, ctx)).rev, machine }, ctx);
	});
}

export async function unshareLogin(key: string): Promise<void> {
	await asOwner(async (ctx) => (await ctx.get(OwnItems, {})).unshare({ key }, ctx));
}

/** A project `name` in `workspace`, and a session in it. */
export async function makeProject(
	workspace: WorkspaceId,
	name: string,
): Promise<{ readonly project: WorkspaceId; readonly session: SessionId }> {
	const { person } = await owner(caseServer(), context);
	const made = await realpath(await mkdtemp(join(tmpdir(), "secrets-project-")));
	process.once("exit", () => rmSync(made, { recursive: true, force: true }));
	const folder = ids.folder(made);
	return caseServer().host.root(async (ctx) => {
		const by = { kind: "person", person } as const;
		const things = await ctx.get(Things, {});
		const project = (await makeWorkspace(things, Project, { workspace, name, input: { folder }, by }, ctx)).workspace;
		const made = { workspace: project, name: "Chat", input: {}, by };
		return { project, session: sessionOf((await makeWorkspace(things, SessionWorkspace, made, ctx)).workspace) };
	}, context);
}

/** A session right in `workspace`. */
export async function makeSession(workspace: WorkspaceId): Promise<SessionId> {
	const { person } = await owner(caseServer(), context);
	return caseServer().host.root(async (ctx) => {
		const made = { workspace, name: "Chat", input: {}, by: { kind: "person", person } as const };
		return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace);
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

/** Plugin `plugin` asks to read `name`, as `readers.ts` notes it and raises its card. */
export async function pluginAsks(plugin: string, name: string, workspace?: WorkspaceId): Promise<RequestId> {
	const { person } = await owner(caseServer(), context);
	return caseServer().host.root(async (ctx) => {
		const why = "Shows the weather";
		const { ask } = await (await ctx.get(KeyStore, {})).wish({ plugin, name, workspace: workspace ?? "", why }, ctx);
		return raise(plugin, name, ask, person, workspace, ctx);
	}, context);
}

/** The same card, made by somebody else: Secrets noted nothing of it. */
export async function forgedAsk(plugin: string, name: string): Promise<RequestId> {
	const { person } = await owner(caseServer(), context);
	return caseServer().host.root((ctx) => raise(plugin, name, "made-up", person, undefined, ctx), context);
}

async function raise(
	plugin: string,
	name: string,
	ask: string,
	person: PersonId,
	workspace: WorkspaceId | undefined,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<RequestId> {
	const things = await ctx.get(Things, {});
	const by = { kind: "plugin", plugin: plugin as PluginName } as const;
	const place = workspace ?? (await things.pi({}, ctx));
	const made = { workspace: place, input: { ask, plugin, name }, why: "Shows the weather", by, to: [person] };
	return (await raiseAsServer(things, PluginKeyRequest, made, ctx)).request;
}

/** Whether `plugin` may read `key`. */
export async function mayRead(plugin: string, key: string): Promise<boolean> {
	return caseServer().host.root(async (ctx) => (await ctx.get(KeyStore, {})).mayRead({ plugin, key }, ctx), context);
}

/** Moves `session` from `parent` to `to`. */
export async function moveSession(session: SessionId, parent: WorkspaceId, to: WorkspaceId): Promise<void> {
	const by = await owner(caseServer(), context);
	await (await caseServer().client(by, context)).root(async (ctx) => {
		const held = await ctx.get(Workspace, { workspace: parent });
		await withTicks(held, "move")!.moveWorkspace({ workspace: session, to }, ctx);
	}, context);
}

/** The owner renames `workspace`. */
export async function rename(workspace: WorkspaceId, name: string): Promise<void> {
	const by = await owner(caseServer(), context);
	await (await caseServer().client(by, context)).root(async (ctx) => {
		const held = await ctx.get(Workspace, { workspace });
		await withTicks(held, "rename")!.setName({ name }, ctx);
	}, context);
}
