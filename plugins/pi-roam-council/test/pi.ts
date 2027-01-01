// A throwaway Pi with this plugin and the scripted models: the real server in this process, its session workers
// processes of their own.

import { cp, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	type KindName,
	MyMarks,
	type PiRoamPrincipal,
	type Reference,
	SelectionList,
	type SessionId,
	sessionOf,
	type ThingId,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type ProviderId, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, ROOT_MAIN, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { type CouncilId, CouncilKind, type DiscussionId, ReadAt, type Setup, type Turn } from "../contract.ts";
import { AllCouncils } from "../selections.ts";
import { type Logged, type Rule, ScriptedProvider } from "./models/contract.ts";
import { pluginCopy } from "./plugin-copy.ts";

const MODELS = resolve(import.meta.dirname, "models");

export type TestPi = Awaited<ReturnType<typeof testPi>>;
type Council = Reference<typeof CouncilKind.contract>;

/**
 * The plugin as 0.1.1 was for what it stores: no summary on its rows, no facts published, no mark. Its tables are the
 * same ones.
 */
async function asBefore(plugin: string): Promise<void> {
	const change = async (name: string, from: string, to: string) => {
		const text = await readFile(join(plugin, name), "utf8");
		if (!text.includes(from)) throw new Error(`${name} has no ${from}`);
		await writeFile(join(plugin, name), text.replace(from, to));
	};
	await change("contract.ts", "\tsummary: CouncilSummary,\n", "");
	await change(
		"facts.ts",
		"const publish = async (council: CouncilId, context: Context): Promise<void> => {",
		"const publish = async (council: CouncilId, context: Context): Promise<void> => { return;",
	);
	await change("server.ts", "\tserveMarks(host, [ReadAt]);\n", "");
}

export async function testPi({ before = false } = {}) {
	const folder = await realpath(await mkdtemp(join(tmpdir(), "council-")));
	const plugin = await pluginCopy(resolve(import.meta.dirname, ".."), await mkdtemp(join(folder, "plugin-")));
	// The scripted models again, under the name of the provider whose models keep tools of their own.
	const tooled = join(folder, "tooled");
	await cp(MODELS, tooled, { recursive: true });
	for (const name of await readdir(tooled)) {
		const text = await readFile(join(tooled, name), "utf8");
		const renamed = text.replaceAll("test.models", "edgardo.antigravity").replace('"scripted", {', '"provider", {');
		await writeFile(join(tooled, name), renamed);
	}
	const now = join(folder, "now");
	await cp(plugin, now, { recursive: true });
	if (before) await asBefore(plugin);
	const plugins = [plugin, MODELS, tooled, TEST_MODEL_PROVIDER];
	const say = (rules: readonly Rule[]) => writeFile(join(folder, "rules.json"), JSON.stringify(rules));
	await say([]);
	let server: TestServer = await testServer({ plugins }, context);
	const owner: PagePerson = await machineOwner(server, context);
	const by = { kind: "person", person: owner.person } as const;
	const asServer = <T>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => server.host.root(act, context);
	const as = async <T>(who: PiRoamPrincipal, act: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> =>
		(await server.client(who, context)).root(act, context);
	const root = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const provider = await asServer(
		async (ctx) =>
			(
				await makeThing(
					await ctx.get(Things, {}),
					ScriptedProvider,
					{ workspace: root, name: "Scripted", input: { folder }, by },
					ctx,
				)
			).thing as ProviderId,
	);
	const model = (id: string, from: ProviderId = provider) => ({
		provider: from,
		model: ids.model(id),
		thinking: "off" as const,
	});
	const pi = {
		root,
		folder,
		owner,
		provider,
		model,
		asServer,
		as,
		say,
		server: () => server,
		/** The provider that offers model `id`, once Pi lists it. */
		providerOf: (id: string) =>
			asServer(async (ctx) => {
				const list = await ctx.get(SessionModels, { workspace: root, agents: "new" });
				await until(list.complete, (complete) => complete, ctx);
				return (await list.list!({}, ctx)).find(({ models }) => models.some(({ model }) => model === id));
			}),
		withTools: async () => {
			const provider = await asServer(async (ctx) => {
				const things = await ctx.get(Things, {});
				const kind = "edgardo.antigravity.provider" as KindName;
				const made = { kind, workspace: root, name: "Tooled", input: { folder }, by };
				return (await things.make(made, ctx)).thing as ProviderId;
			});
			return { provider, model: "heron" };
		},
		/** What the models were sent, oldest first. */
		calls: async (event: Logged["event"] = "asked"): Promise<Logged[]> => {
			const text = await readFile(join(folder, "calls.jsonl"), "utf8").catch(() => "");
			return text
				.split("\n")
				.filter(Boolean)
				.map((line) => JSON.parse(line) as Logged)
				.filter((each) => each.event === event);
		},
		council: (setup: Partial<Setup> = {}, workspace: WorkspaceId = root): Promise<CouncilId> =>
			asServer(async (ctx) => {
				const input: Setup = {
					members: ["larch", "heron", "quartz"].map((id) => ({ model: model(id), role: "" })),
					chair: { kind: "model", model: model("tide") },
					rounds: 2,
					waitSeconds: 60,
					...setup,
				};
				const made = { workspace, name: "Elders", input, by };
				return (await makeThing(await ctx.get(Things, {}), CouncilKind, made, ctx)).thing;
			}),
		on: <T>(
			council: CouncilId,
			act: (held: Council, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
			who: PiRoamPrincipal = owner,
		) => as(who, async (ctx) => act(await ctx.get(CouncilKind.contract, { workspace: root, thing: council }), ctx)),
		put: (council: CouncilId, question: string, more: object = {}): Promise<DiscussionId> =>
			pi.on(council, async (held, ctx) => (await held.put!({ question, ...more }, ctx)).discussion),
		turns: (council: CouncilId, discussion: DiscussionId): Promise<Turn[]> =>
			pi.on(council, async (held, ctx) => (await held.discussion!({ discussion }, ctx)).turns),
		/** Its last question, once `is` holds of it. */
		until: (council: CouncilId, discussion: DiscussionId, is: (turn: Turn) => boolean) =>
			eventually(async () => {
				const turn = (await pi.turns(council, discussion)).at(-1);
				return turn !== undefined && is(turn) && turn;
			}),
		ended: (council: CouncilId, discussion: DiscussionId) =>
			pi.until(council, discussion, ({ state }) => state !== "running"),
		sessions: (): Promise<string[]> =>
			as(owner, async (ctx) => {
				const watch = await (await ctx.get(Workspace, { workspace: root })).children.watch(ctx);
				await watch.stop();
				return watch.value.rows.map(({ name }) => name);
			}),
		removeThing: (thing: ThingId) =>
			asServer(async (ctx) => void (await (await ctx.get(Things, {})).remove({ thing }, ctx))),
		person: (name: string, where: WorkspaceId, role: "viewer" | "participant" | "editor") =>
			person(server, { name, in: [where], role }, context),
		/** A place beside the councils, for somebody else. */
		place: (name: string): Promise<WorkspaceId> =>
			asServer(async (ctx) => {
				const { Project } = await import("@earendil-works/pi-roam/v1/coding");
				const input = { folder: ids.folder(folder) };
				return (await makeWorkspace(await ctx.get(Things, {}), Project, { workspace: root, name, input, by }, ctx))
					.workspace;
			}),
		/** A session whose agent runs `script`, a tool script or an answer each. */
		session: async (script: readonly string[]): Promise<SessionId> => {
			const from = await testModelProvider(server, { workspace: root, by: owner, name: "Agent", script }, context);
			return asServer(async (ctx) => {
				const made = { workspace: root, name: "Desk", input: { model: model("faux-1", from) }, by };
				return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace);
			});
		},
		/** Says `text` in a session; its agent's answer. */
		talk: (session: SessionId, text: string): Promise<string> =>
			asServer(async (ctx) => {
				const control = await ctx.get(SessionControl, { session });
				await control.send({ text, author: { ...by, name: "Ana" }, requestId: text }, ctx);
				return eventually(async () => {
					const { state, answers } = await control.answer({ entries: 100 }, ctx);
					return state === "idle" && answers.at(-1)?.text;
				});
			}),
		/** Everything in a session's main conversation, as text. */
		transcript: (session: SessionId): Promise<string> =>
			as(owner, async (ctx) => {
				const at = { session, conversation: ROOT_MAIN };
				const feed = withTicks(await ctx.get(AgentConversation, at), "read")!;
				const { items } = await feed.entries({ limit: 100, order: "ascending" }, ctx);
				return (items as { model?: unknown }[]).map(({ model }) => JSON.stringify(model ?? null)).join("\n");
			}),
		/** Starts the Pi again with the plugin as it is now, or as it was `before`, on the same data. */
		restartAs: async (version: "now" | "before") => {
			await cp(now, plugin, { recursive: true });
			if (version === "before") await asBefore(plugin);
			server = await server.restart(context);
		},
		/** The councils as `who`'s sidebar lists them. */
		listed: (who: PiRoamPrincipal = owner) =>
			as(who, async (ctx) => {
				const list = await ctx.get(SelectionList, { screen: "test", selection: AllCouncils.name, workspace: root });
				const watch = await list.list.watch(ctx);
				await watch.stop();
				return watch.value.rows;
			}),
		/** Marks `council` read up to `at` for `who`, as its page does. */
		read: (council: CouncilId, at: EpochMs, who: PiRoamPrincipal = owner) =>
			as(who, async (ctx) => {
				const marks = await ctx.get(MyMarks, {});
				await marks.set({ workspace: root, row: council, mark: ReadAt.name, value: at }, ctx);
			}),
		restart: async () => {
			server = await server.restart(context);
		},
		close: async () => {
			await server.close(context);
			await rm(folder, { recursive: true, force: true });
		},
	};
	return pi;
}

/** The agent's answer that runs `code` as a script. */
export const script = (code: string) => callAnswer("codemode", { code });

/** Asks `look` until it answers something. */
export async function eventually<T>(look: () => Promise<T | undefined | null | false>, seconds = 40): Promise<T> {
	const end = Date.now() + seconds * 1_000;
	while (Date.now() < end) {
		const found = await look();
		if (found) return found;
		await new Promise((done) => setTimeout(done, 60));
	}
	throw new Error(`not within ${seconds} s`);
}
