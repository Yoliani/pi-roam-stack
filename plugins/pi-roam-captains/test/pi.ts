// A throwaway Pi with this plugin and a scripted model, for the tests: the real server, its session workers processes.

import { cp, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { Captain, type CaptainInput, type CaptainSummary } from "../contract.ts";

const HERE = fileURLToPath(new URL("../", import.meta.url));

export type TestPi = Awaited<ReturnType<typeof testPi>>;

/** Starts one; `close` ends it and removes its folders. */
export async function testPi() {
	// A plugin root may not hold Pi's own plugins, which node_modules does: the server loads a copy without it.
	const base = await mkdtemp(join(tmpdir(), "captains-"));
	const plugin = join(base, "captains");
	await cp(HERE, plugin, { recursive: true, filter: (path) => !/\/(node_modules|test|\.git)$/.test(path) });
	const folder = ids.folder(await realpath(await mkdtemp(join(tmpdir(), "captains-work-"))));
	let server: TestServer = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	const owner: PagePerson = await machineOwner(server, context);
	const by = { kind: "person", person: owner.person } as const;
	const asServer = <T>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => server.host.root(act, context);
	const root = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const device = await asServer(
		async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId,
	);
	return {
		root,
		folder,
		owner,
		asServer,
		/** The folder as a location on this device. */
		at: (path: FolderPath = folder) => ({ kind: "folder", location: { machine: device, folder: path } }) as const,
		/** A model answering each request with the next of `script`. */
		model: async (name: string, script: string[]) => ({
			provider: await testModelProvider(server, { workspace: root, by: owner, name, script }, context),
			model: ids.model("faux-1"),
			thinking: "off" as const,
		}),
		makeCaptain: (name: string, input: CaptainInput) =>
			asServer(async (ctx) => {
				const things = await ctx.get(Things, {});
				return (await makeWorkspace(things, Captain, { workspace: root, name, input, by }, ctx)).workspace;
			}),
		makeSession: (workspace: WorkspaceId, name: string, input: object): Promise<SessionId> =>
			asServer(async (ctx) => {
				const things = await ctx.get(Things, {});
				return sessionOf(
					(await makeWorkspace(things, SessionWorkspace, { workspace, name, input, by }, ctx)).workspace,
				);
			}),
		/** What lists show of captain `captain`; `null` before its chat is made. */
		summaryOf: (captain: WorkspaceId) =>
			asServer(async (ctx) => {
				const [facts] = await (await ctx.get(Things, {})).factsOf({ rows: [captain] }, ctx);
				return (facts?.summary ?? null) as CaptainSummary | null;
			}),
		sessionsIn: (place: WorkspaceId) =>
			asServer(async (ctx) => {
				const watch = await (await ctx.get(Workspace, { workspace: place })).children.watch(ctx);
				await watch.stop();
				return watch.value.rows.map(({ workspace, name }) => ({ session: sessionOf(workspace), name }));
			}),
		restart: async () => {
			server = await server.restart(context);
		},
		server: () => server,
		close: async () => {
			await server.close(context);
			await rm(base, { recursive: true, force: true });
			await rm(folder, { recursive: true, force: true });
		},
	};
}

/** Asks `look` until it answers something, for at most `seconds`. */
export async function eventually<T>(
	what: string,
	look: () => Promise<T | undefined | null | false>,
	seconds = 40,
): Promise<T> {
	const end = Date.now() + seconds * 1_000;
	while (Date.now() < end) {
		const found = await look();
		if (found) return found;
		await new Promise((done) => setTimeout(done, 150));
	}
	throw new Error(`${what}: not within ${seconds} s`);
}
