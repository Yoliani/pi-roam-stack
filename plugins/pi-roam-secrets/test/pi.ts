// A throwaway Pi with this plugin, for the server's tests: its owner, its projects and their sessions.
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { AgentKeys, EVERYWHERE, OwnKeys, type Scope } from "../own.ts";
import { Box } from "./box/contract.ts";
import { pluginCopy } from "./plugin-copy.ts";

export type TestPi = Awaited<ReturnType<typeof testPi>>;

/** Starts one; `close` ends it and removes its folders. */
export async function testPi() {
	const base = await realpath(await mkdtemp(join(tmpdir(), "secrets-")));
	const plugin = await pluginCopy(resolve(import.meta.dirname, ".."), base);
	const box = resolve(import.meta.dirname, "box");
	let server: TestServer = await testServer({ plugins: [plugin, box, TEST_MODEL_PROVIDER] }, context);
	const owner = await machineOwner(server, context);
	const by = { kind: "person", person: owner.person } as const;
	const asServer = <T>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => server.host.root(act, context);
	const root = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const device = await asServer(
		async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId,
	);
	const as = async <T>(who: PiRoamPrincipal, act: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> =>
		(await server.client(who, context)).root(act, context);
	return {
		server: () => server,
		plugin,
		root,
		owner,
		device,
		as,
		/** What the owner does with their keys. */
		own: <T>(act: (own: Reference<typeof OwnKeys>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
			as(owner, async (ctx) => act(await ctx.get(OwnKeys, {}), ctx)),
		/** What the agents of `session` do with them. */
		agents: <T>(
			session: SessionId,
			act: (agents: Reference<typeof AgentKeys>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
		) => as({ kind: "worker", session }, async (ctx) => act(await ctx.get(AgentKeys, {}), ctx)),
		add: (name: string, value: string, scope: Scope = EVERYWHERE, elsewhere = false) =>
			as(owner, async (ctx) =>
				(await ctx.get(OwnKeys, {})).add({ name, value, about: `For ${name}`, scope, elsewhere }, ctx),
			),
		makeProject: (name: string, workspace: WorkspaceId = root) =>
			asServer(async (ctx) => {
				const made = { workspace, name, input: { folder: ids.folder(base) }, by };
				return (await makeWorkspace(await ctx.get(Things, {}), Project, made, ctx)).workspace;
			}),
		makeSession: (workspace: WorkspaceId = root) =>
			asServer(async (ctx) => {
				const made = { workspace, name: "Chat", input: {}, by };
				return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace);
			}),
		makeBox: () =>
			asServer(async (ctx): Promise<MachineId> => {
				const made = { workspace: root, name: "build-box", input: {}, by };
				return (await makeThing(await ctx.get(Things, {}), Box, made, ctx)).thing;
			}),
		folder: base,
		restart: async () => {
			server = await server.restart(context);
		},
		close: async () => {
			await server.close(context);
			await rm(base, { recursive: true, force: true });
		},
	};
}

/** The names of `rows`, in order. */
export const namesOf = (rows: readonly { readonly name: string }[]) => rows.map(({ name }) => name);

/** Asks `probe` again until `done` passes its answer; the case's own limit ends it. */
export async function eventually<T>(probe: () => Promise<T>, done: (now: T) => boolean): Promise<T> {
	for (;;) {
		const now = await probe();
		if (done(now)) return now;
		await new Promise((again) => setTimeout(again, 20));
	}
}
