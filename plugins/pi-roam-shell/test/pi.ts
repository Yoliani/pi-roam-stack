// A throwaway Pi with this plugin and a scripted model: the real server in this process, its session workers and the
// machine's helper processes of their own. `close` ends all of them, and what the commands of a test left running.

import { cp, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	type Reference,
	type Role,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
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
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { CodingToolsKind } from "@earendil-works/pi-roam/v1/tools";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { ShellTools } from "../contract.ts";
import { AgentShell, type CommandId, SessionCommands } from "../own.ts";
import { CommandStore } from "../store.ts";

const HERE = fileURLToPath(new URL("../", import.meta.url));

/** The plugin's own files in a folder of their own: a plugin root may not hold Pi's plugins, which node_modules does. */
export async function pluginCopy(): Promise<string> {
	const copy = join(await mkdtemp(join(tmpdir(), "shell-plugin-")), "shell");
	for (const name of await readdir(HERE))
		if (/\.(ts|tsx|css|json|md)$/.test(name) && name !== "package-lock.json")
			await cp(join(HERE, name), join(copy, name));
	return copy;
}

export type TestPi = Awaited<ReturnType<typeof testPi>>;

/** `isPlain`: without this plugin, for what Pi does by itself. */
export async function testPi({
	more = [],
	isPlain = false,
}: {
	readonly more?: readonly string[];
	readonly isPlain?: boolean;
} = {}) {
	const plugin = await pluginCopy();
	const folder = ids.folder(await realpath(await mkdtemp(join(tmpdir(), "shell-work-"))));
	const plugins = [...(isPlain ? [] : [plugin]), ...more, TEST_MODEL_PROVIDER];
	let server: TestServer = await testServer({ plugins }, context);
	const owner: PagePerson = await machineOwner(server, context);
	const by = { kind: "person", person: owner.person } as const;
	const asServer = <T>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => server.host.root(act, context);
	const as = async <T>(who: PiRoamPrincipal, act: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> =>
		(await server.client(who, context)).root(act, context);
	const root = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const place = await asServer(
		async (ctx) =>
			(
				await makeWorkspace(
					await ctx.get(Things, {}),
					Project,
					{ workspace: root, name: "webshop", input: { folder }, by },
					ctx,
				)
			).workspace,
	);
	const machine = await asServer(
		async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId,
	);
	const pi = {
		root,
		folder,
		place,
		machine,
		owner,
		as,
		asServer,
		server: () => server,
		model: async (name: string, script: string[]) => ({
			provider: await testModelProvider(server, { workspace: root, by: owner, name, script }, context),
			model: ids.model("faux-1"),
			thinking: "off" as const,
		}),
		person: (name: string, where: WorkspaceId, role: Exclude<Role, "none"> = "editor") =>
			person(server, { name, in: [where], role }, context),
		makeSession: (name: string, input: object = {}): Promise<SessionId> =>
			asServer(async (ctx) =>
				sessionOf(
					(
						await makeWorkspace(
							await ctx.get(Things, {}),
							SessionWorkspace,
							{ workspace: place, name, input, by },
							ctx,
						)
					).workspace,
				),
			),
		archive: (session: SessionId, archived = true) =>
			as(owner, async (ctx) => {
				const at = withTicks(await ctx.get(Workspace, { workspace: place }), "move")!;
				await at.archiveWorkspace({ workspace: session as unknown as WorkspaceId, archived }, ctx);
			}),
		delete: (session: SessionId) =>
			as(owner, async (ctx) => {
				const at = withTicks(await ctx.get(Workspace, { workspace: place }), "move")!;
				await at.removeWorkspace({ workspace: session as unknown as WorkspaceId }, ctx);
			}),
		/** Switches `move` for the whole Pi, as its Settings do. */
		switchMove: (on: boolean) =>
			as(owner, async (ctx) => {
				const thing = await asServer(
					async (own) => (await own.get(OneThing, { kind: ShellTools.name })).thing.value as never,
				);
				const tools = await ctx.get(ShellTools.contract, { workspace: root, thing });
				await withTicks(tools, "edit")!.switchTool({ tool: "move", on }, ctx);
			}),
		/** What runs of `bash` in `session` that a person can move. */
		waiting: (session: SessionId) =>
			pi.asPerson(owner, session, async (own, ctx) => (await own.list({}, ctx)).waiting),
		/** Moves the `bash` command of `session` once it can be. */
		move: async (session: SessionId) => {
			const { call } = await eventually("a command to move", async () => (await pi.waiting(session))[0]);
			return pi.asPerson(owner, session, async (own, ctx) => (await own.move({ call }, ctx)).id);
		},
		/** The results of its tool calls, without what differs from run to run. */
		results: async (session: SessionId) =>
			(await pi.entries(session)).flatMap((entry) =>
				((entry.model ?? []) as unknown as Record<string, unknown>[])
					.filter(({ role }) => role === "toolResult")
					.map(({ content, isError, toolName }) => ({
						toolName,
						isError,
						content: JSON.parse(
							JSON.stringify(content)
								.replaceAll(folder, "<folder>")
								.replace(/\/[^"\s]*pi-output[^"\s]*/g, "<file>")
								.replace(/Wall time [\d.]+/g, "Wall time"),
						) as unknown,
					})),
			),
		/** Gives session `session` coding tools of its own, without bash. */
		withoutBash: (session: SessionId) =>
			asServer(async (ctx) => {
				const made = {
					workspace: session as string as WorkspaceId,
					name: "No bash",
					input: { disabled: ["bash"] },
					by,
				};
				await makeThing(await ctx.get(Things, {}), CodingToolsKind, made as never, ctx);
			}),
		say: (session: SessionId, text: string) =>
			asServer(async (ctx) => {
				const author = { kind: "person", person: owner.person, name: "Ana" } as const;
				await (await ctx.get(SessionControl, { session })).send({ text, author, requestId: text }, ctx);
			}),
		/** A person's Stop. */
		stopAgent: (session: SessionId) =>
			asServer(async (ctx) => void (await (await ctx.get(SessionControl, { session })).stop({}, ctx))),
		shells: (session: SessionId) =>
			pi.asPerson(owner, session, async (own, ctx) =>
				(await own.list({}, ctx)).commands.flatMap(({ shell }) => (shell === null ? [] : [shell])),
			),
		/** The messages of session `session`'s main conversation, oldest first. */
		entries: (session: SessionId): Promise<EntryRecord[]> =>
			as(owner, async (ctx) => {
				const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
				const [row] = (await until(things.list, (found) => found.rows.length > 0, within("the agent", ctx))).rows;
				const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
				const main = (await until(agent.main, (key) => key !== null, within("main", ctx)))!;
				const feed = withTicks(await ctx.get(AgentConversation, { session, conversation: main }), "read")!;
				return (await feed.entries({ limit: 100, order: "ascending" }, ctx)).items as EntryRecord[];
			}),
		transcript: async (session: SessionId): Promise<string> =>
			(await pi.entries(session)).map((entry) => JSON.stringify(entry.model ?? null)).join("\n"),
		/** What a session's own agents may call. */
		asAgent: <T>(
			session: SessionId,
			act: (own: Reference<typeof AgentShell>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
		) => as({ kind: "worker", session }, async (ctx) => act(await ctx.get(AgentShell, { session }), ctx)),
		start: (session: SessionId, commands: string[], tells = false): Promise<CommandId[]> =>
			pi.asAgent(session, async (own, ctx) => {
				const location = { machine, folder };
				const made = await own.start({ location, commands, tells, conversation: MAIN }, ctx);
				return made.commands.map(({ id }) => id);
			}),
		wait: (session: SessionId, id: CommandId, ms = 15_000) =>
			pi.asAgent(session, (own, ctx) => own.wait({ id, lines: 2_000, conversation: MAIN, ms }, ctx)),
		read: (session: SessionId, id: CommandId) =>
			pi.asAgent(session, (own, ctx) => own.read({ id, lines: 2_000, conversation: OTHER }, ctx)),
		/** What a person may call. */
		asPerson: <T>(
			who: PiRoamPrincipal,
			session: SessionId,
			act: (own: Reference<typeof SessionCommands>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
		) => as(who, async (ctx) => act(await ctx.get(SessionCommands, { session }), ctx)),
		store: <T>(act: (store: Reference<typeof CommandStore>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
			asServer(async (ctx) => act(await ctx.get(CommandStore, {}), ctx)),
		restart: async () => {
			server = await server.restart(context);
		},
		/** Stops it, runs `off`, and starts it again. */
		whileOff: async (off: () => Promise<unknown>) => {
			const { dataDir } = server;
			await server.stop(context);
			await off();
			server = await testServer({ plugins, dataDir }, context);
		},
		/** Changes this plugin's file `name` and has Pi take it up, as an update does. */
		reload: async (name: string, comment: string) => {
			const path = join(plugin, name);
			await writeFile(path, `${await readFile(path, "utf8")}\n// ${comment}\n`);
			await new Promise((done) => setTimeout(done, 1_000));
			return server.apply(context);
		},
		close: async () => {
			for (const row of isPlain ? [] : await pi.store((store, ctx) => store.held({}, ctx)))
				if (row.running) await pi.stopHard(row.session, row.id);
			await server.close(context);
			await rm(join(plugin, ".."), { recursive: true, force: true });
			await rm(folder, { recursive: true, force: true });
		},
		stopHard: (session: SessionId, id: CommandId) =>
			pi.asPerson(owner, session, (own, ctx) => own.stop({ id }, ctx)).catch(() => undefined),
	};
	return pi;
}

/** Conversations no session has: what is started for one is told to the session's own. */
export const MAIN = "900001" as ConversationKey;
export const OTHER = "900002" as ConversationKey;

/** The model's answer that runs `code` as a script. */
export const script = (code: string) => callAnswer("codemode", { code });
export const TOOLS = "tools.edgardo__shell__tools__";

/** Asks `look` until it answers something, for at most `seconds`. */
export async function eventually<T>(
	what: string,
	look: () => Promise<T | undefined | null | false>,
	seconds = 30,
): Promise<T> {
	const end = Date.now() + seconds * 1_000;
	while (Date.now() < end) {
		const found = await look();
		if (found) return found;
		await new Promise((done) => setTimeout(done, 100));
	}
	throw new Error(`${what}: not within ${seconds} s`);
}

/** Whether process `pid` is there. */
export function isAlive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}
