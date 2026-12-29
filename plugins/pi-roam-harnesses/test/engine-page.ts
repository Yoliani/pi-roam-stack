// The coding app on a throwaway Pi whose harnesses are the stand-in (`fake-harness.mjs`), for the full-page tests and the
// pictures: a project with made-up people and content.
import { cp, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { type ProviderId, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { makeWorkspace, Things, thingIdFor } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, ConversationChoice, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	openPage,
	person,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import { HarnessProvider } from "../engine/contract.ts";
import { keyIn } from "../engine/rows.ts";
import { commandVariable, HARNESS_IDS, type HarnessId, listVariable } from "../harnesses.ts";
import type { Level } from "../levels.ts";

export const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

type Agent = { readonly name: string; readonly harness: string; readonly steps: readonly unknown[] };

export async function openPi(
	viewport: Viewport,
	commands: Partial<Record<HarnessId, string>> = {},
	/** Each harness lists models (`fake-list.mjs`). */
	hasLists = false,
) {
	const own = await realpath(await mkdtemp(join(tmpdir(), "harness-page-")));
	const plugin = join(own, "pi-roam-harnesses");
	const skip = new Set(["node_modules", "test"]);
	await cp(resolve(import.meta.dirname, ".."), plugin, {
		recursive: true,
		filter: (from) => !skip.has(basename(from)),
	});
	const work = join(own, "web-shop");
	await mkdir(work);
	const fake = fileURLToPath(new URL("fake-harness.mjs", import.meta.url));
	for (const id of HARNESS_IDS) process.env[commandVariable(id)] = commands[id] ?? `${fake} ${id}`;
	const list = fileURLToPath(new URL("fake-list.mjs", import.meta.url));
	if (hasLists) {
		process.env.FAKE_LISTS = own;
		for (const id of HARNESS_IDS) process.env[listVariable(id)] = `'${process.execPath}' '${list}' ${id}`;
	}
	const scripts: Record<string, readonly unknown[]> = {};
	const plan = join(own, "scripts.json");
	await writeFile(plan, "{}");
	process.env.FAKE_ACP_SCRIPTS = plan;
	const page = await openPage(
		{
			plugins: [TEST_MODEL_PROVIDER, plugin],
			// Admin: they may change how harnesses start. No picture says whose computer this is.
			as: async (server, ctx) => {
				const root = await server.host.root(async (c) => (await c.get(Things, {})).pi({}, c), ctx);
				return person(server, { name: "Ada Lind", in: [root], role: "admin" }, ctx);
			},
			viewport,
			colorScheme: "dark",
			allowWarnings: "the stand-ins are no real sign-ins",
			ownServer: "its environment names the stand-in harness",
		},
		context,
	);
	const { server, browser } = page;
	const by = { kind: "person", person: page.as.person } as const;
	const { root, home } = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const made = { workspace: pi, name: "Web shop", input: { folder: ids.folder(work) }, by };
		return { root: pi, home: (await makeWorkspace(things, Project, made, ctx)).workspace };
	}, context);
	const engines: ProviderId = thingIdFor(root, HarnessProvider, keyIn(root));
	const model = async (script: string[], name = "Lead") => ({
		provider: await testModelProvider(server, { workspace: root, by: page.as, name, script }, context),
		model: ids.model("faux-1"),
		thinking: "off" as const,
	});
	await model(["ok"], "Everyday");
	const isOffered = () =>
		server.host.root(async (ctx) => {
			const models = await ctx.get(SessionModels, { workspace: root, agents: "new" });
			await until(models.complete, (isComplete) => isComplete, ctx);
			return (await models.list!({}, ctx)).some(
				({ provider, models: rows }) => provider === engines && rows.length > 0,
			);
		}, context);
	while (!(await isOffered())) await wait(50);
	return {
		server,
		browser,
		root,
		home,
		engines,
		never: join(own, "never"),
		/** A file that says how the lists answer (`fails`, `slow`, `more`). */
		listsAre: (how: string) => join(own, how),
		model,
		/** What a harness does at a prompt with `words` in it. */
		plan: async (words: string, steps: readonly unknown[]) => {
			scripts[words] = steps;
			await writeFile(plan, JSON.stringify(scripts));
		},
		harness: (id: string) => ({ provider: engines, model: ids.model(id), thinking: "off" as const }),
		/** A session in the project, and its first message. */
		start: (name: string, chosen: Awaited<ReturnType<typeof model>>, text: string): Promise<SessionId> =>
			server.host.root(async (ctx) => {
				const made = { workspace: home, name, input: { model: chosen }, by };
				const session = sessionOf(
					(await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace,
				);
				const author = { kind: "person", person: page.as.person, name: page.as.name } as const;
				await (await ctx.get(SessionControl, { session })).send({ text, author, requestId: name }, ctx);
				return session;
			}, context),
		/** The main agent's call that starts `agents` at once. */
		spawning: (agents: readonly Agent[]) =>
			callAnswer("codemode", {
				code: `return await Promise.all(${JSON.stringify(agents)}.map(({ name, harness, steps }) =>
					tools.pi__subagents__tools__spawn({ name, task: "script:" + JSON.stringify(steps),
						model: { provider: ${JSON.stringify(engines)}, model: harness, thinking: "off" } })))`,
			}),
		open: (workspace: WorkspaceId | SessionId) => page.open(`/at/w/${workspace}?app=${CodingApp}`),
		openThing: (workspace: WorkspaceId, thing: string) => page.open(`/at/w/${workspace}/t/${thing}`),
		startsAt: (harness: HarnessId, level: Level) =>
			server.host.root(
				async (ctx) => {
					const held = await ctx.get(HarnessProvider.contract, { workspace: root, thing: engines as never });
					await withTicks(held, "levels")!.setLevel({ harness, level }, ctx);
				},
				context,
				{ principal: page.as },
			),
		close: async () => {
			await page.close(context);
			delete process.env.FAKE_ACP_SCRIPTS;
			delete process.env.FAKE_LISTS;
			for (const id of HARNESS_IDS) {
				delete process.env[commandVariable(id)];
				delete process.env[listVariable(id)];
			}
			await rm(own, { recursive: true, force: true });
		},
	};
}

type Opened = Awaited<ReturnType<typeof openPi>>;

/** The sessions in the project. */
export const sessionsIn = ({ server, home }: Opened): Promise<SessionId[]> =>
	server.host.root(async (ctx) => {
		const { children } = await ctx.get(Workspace, { workspace: home });
		const watch = await children.watch(ctx);
		const { rows } = watch.value;
		await watch.stop();
		return rows.map(({ workspace }) => sessionOf(workspace));
	}, context);

/** What `session`'s main conversation answers with. */
export const modelOf = ({ server }: Opened, session: SessionId) =>
	server.host.root(async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, ctx)).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
		const main = (await until(agent.main, (key) => key !== null, ctx))!;
		return (await ctx.get(ConversationChoice, { session, conversation: main })).model.value;
	}, context);
