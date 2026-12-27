// A throwaway Pi with this plugin and a scripted model, for the tests: the real server, its session workers processes.

import { cp, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type Context,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, OneThing, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import {
	AgentConversation,
	AgentKind,
	ROOT_MAIN,
	type SessionControl,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { Captain, type CaptainInput, type CaptainSummary, type CrewId, CrewKind } from "../contract.ts";

const HERE = fileURLToPath(new URL("../", import.meta.url));

export type TestPi = Awaited<ReturnType<typeof testPi>>;

/** What an answer of the test's model says it used: a cent, or nothing at all, as a provider that counts no tokens. */
const USED = {
	priced: "Object.assign(message.usage.cost, { output: 0.01, total: 0.01 })",
	uncounted: "Object.assign(message.usage, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0 })",
} as const;

/** The test model's answer saying so: its stream's messages carry it, as a real provider's do. */
const answering = (used: keyof typeof USED) => `const stream = faux.provider.streamSimple(model, context, options);
			const price = (message) => message && ${USED[used]};
			return new Proxy(stream, { get: (from, key) => {
				if (key === "result") return async () => { const message = await from.result(); price(message); return message; };
				if (key === Symbol.asyncIterator) return async function* () {
					for await (const event of from) { price(event.message); price(event.error); yield event; }
				};
				const value = from[key];
				return typeof value === "function" ? value.bind(from) : value;
			} });`;

/**
 * Starts one; `close` ends it and removes its folders. `old`: the plugin's files that are another version's at first;
 * `used`: what its model's answers say they used, when not tokens without a price.
 */
export async function testPi(old: Readonly<Record<string, string>> = {}, used?: keyof typeof USED) {
	// A plugin root may not hold Pi's own plugins, which node_modules does: the server loads a copy without it.
	const base = await mkdtemp(join(tmpdir(), "captains-"));
	const plugin = join(base, "captains");
	await cp(HERE, plugin, { recursive: true, filter: (path) => !/\/(node_modules|test|\.git)$/.test(path) });
	for (const [file, text] of Object.entries(old)) await writeFile(join(plugin, file), text);
	const folder = ids.folder(await realpath(await mkdtemp(join(tmpdir(), "captains-work-"))));
	const changed = join(base, "model");
	if (used !== undefined) {
		await cp(TEST_MODEL_PROVIDER, changed, { recursive: true });
		const worker = join(changed, "worker.ts");
		const code = await readFile(worker, "utf8");
		const at = "return faux.provider.streamSimple(model, context, options);";
		if (!code.includes(at)) throw new Error("the test model provider changed: change its answers anew");
		await writeFile(worker, code.replace(at, answering(used)));
	}
	const plugins =
		used === undefined ? { plugins: [plugin, TEST_MODEL_PROVIDER] } : { plugins: [plugin], shipped: [changed] };
	let server: TestServer = await testServer(plugins, context);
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
		/** Gives the main conversation of session `session` another model, or none. */
		setModel: (session: SessionId, model: ModelChoice | null) =>
			asServer(async (ctx) => {
				const list = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
				const [agent] = (await until(list.list, ({ rows }) => rows.length > 0, within("the agent", ctx))).rows;
				const held = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, agent!)! });
				await withTicks(held, "configure")!.setModel({ conversation: ROOT_MAIN, model }, ctx);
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
		/** Everything in session `session`'s main conversation, as text, oldest first. */
		transcript: async (session: SessionId): Promise<string> => {
			const link = await server.client(owner, context);
			return link.root(async (ctx) => {
				const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
				const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
				const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
				const main = (await until(agent.main, (key) => key !== null, within("main", ctx)))!;
				const feed = withTicks(await ctx.get(AgentConversation, { session, conversation: main }), "read")!;
				const { items } = await feed.entries({ limit: 100, order: "ascending" }, ctx);
				return (items as EntryRecord[]).map((entry) => JSON.stringify(entry.model ?? null)).join("\n");
			}, context);
		},
		restart: async () => {
			server = await server.restart(context);
		},
		/** Restarts it with the plugin's files as they are here. */
		update: async () => {
			for (const file of Object.keys(old)) await cp(join(HERE, file), join(plugin, file));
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

/** Runs `act` as `who` on the crew thing held from `workspace`, over a link signed in as them. */
export async function onCrew<T>(
	pi: Pick<TestPi, "server">,
	who: PiRoamPrincipal,
	workspace: WorkspaceId,
	act: (
		crew: Reference<typeof CrewKind.contract>,
		ctx: Ctx<PiRoamPrincipal>,
		at: { readonly workspace: WorkspaceId; readonly thing: CrewId },
	) => Promise<T>,
): Promise<T> {
	return (await pi.server().client(who, context)).root(async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace, kind: CrewKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the crew", ctx))).rows;
		const at = { workspace, thing: idOf(CrewKind, row!)! };
		return act(await ctx.get(CrewKind.contract, at), ctx, at);
	}, context);
}

type Call = () => Promise<unknown>;

/** Has `around` make the server's calls of `method` on sessions' objects of `contract`, but on session `chat`'s. */
export async function around(
	pi: Pick<TestPi, "server">,
	chat: SessionId | undefined,
	contract: string,
	method: string,
	around: (call: Call) => Promise<unknown>,
): Promise<() => void> {
	const { host } = (await pi.server().host.registry(ServerRuntime, context)).value;
	const { root } = host;
	type Got = { readonly [member: string]: (args: unknown, ctx: Ctx<PiRoamPrincipal>) => Promise<unknown> };
	Object.assign(host, {
		root: (act: (ctx: Ctx<PiRoamPrincipal>) => Promise<unknown>, at: Context) =>
			root.call(
				host,
				async (ctx: Ctx<PiRoamPrincipal>) => {
					const { get } = ctx;
					Object.assign(ctx, {
						get: async (type: typeof SessionControl, params: { session: SessionId }) => {
							const got = (await get.call(ctx, type, params)) as unknown as Got;
							if (type.name !== contract || params.session === chat) return got;
							return new Proxy(got, {
								get: (target, member: string) =>
									member !== method
										? target[member]
										: (args: unknown, own: Ctx<PiRoamPrincipal>) => around(() => target[method]!(args, own)),
							});
						},
					});
					return act(ctx);
				},
				at,
			),
	});
	return () => void Object.assign(host, { root });
}

/** As `around`: they fail with `message`, after they were done when `done`. */
export const failing = (
	pi: Pick<TestPi, "server">,
	chat: SessionId | undefined,
	contract: string,
	method: string,
	message: string,
	done: boolean,
) =>
	around(pi, chat, contract, method, async (call) => {
		if (done) await call();
		throw new Error(message);
	});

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
