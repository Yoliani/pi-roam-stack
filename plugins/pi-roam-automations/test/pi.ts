// A throwaway Pi with this plugin and a scripted model: the real server in this process, its session workers processes
// of their own. The server's clock can be moved on (`clock`), as time passes while a Pi is off or a computer sleeps.

import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	type Reference,
	type Role,
	type SessionId,
	sessionOf,
	type ThingId,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	AgentConversation,
	AgentKind,
	SessionControl,
	SessionDefaultsKind,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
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
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { Engine } from "../engine.ts";
import { type AutomationId, type AutomationRow, type Draft, Mine, type RunRow, type Target } from "../own.ts";
import { MyReminders, type ReminderDraft } from "../reminder.ts";
import { AutomationStore } from "../store.ts";

const HERE = fileURLToPath(new URL("../", import.meta.url));

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

const realNow = Date.now;
let ahead = 0;
/** This process's clock: the server's, not its workers'. */
export const clock = {
	forward: (ms: number) => {
		ahead += ms;
		Date.now = () => realNow() + ahead;
	},
	reset: () => {
		ahead = 0;
		Date.now = realNow;
	},
};

/** The plugin's own files in a folder of their own: a plugin root may not hold Pi's plugins, which node_modules does. */
export async function pluginCopy(): Promise<string> {
	const copy = join(await mkdtemp(join(tmpdir(), "automations-")), "automations");
	for (const name of await readdir(HERE))
		if (/\.(ts|tsx|css|json|md)$/.test(name) && name !== "package-lock.json")
			await cp(join(HERE, name), join(copy, name));
	return copy;
}

/** Version 0.1.3's own files, as they were released, in a folder as `pluginCopy` makes. */
async function oldPlugin(): Promise<string> {
	const copy = join(await mkdtemp(join(tmpdir(), "automations-")), "automations");
	await mkdir(copy);
	await promisify(execFile)("tar", ["-xzf", join(HERE, "test/fixtures/automations-0.1.3.tgz"), "-C", copy]);
	return copy;
}

export type TestPi = Awaited<ReturnType<typeof testPi>>;

/** `start`: `"0.1.3"` starts with that version, until `upgrade`. */
export async function testPi(start: "now" | "0.1.3" = "now") {
	const plugin = await (start === "now" ? pluginCopy() : oldPlugin());
	const folder = ids.folder(await realpath(await mkdtemp(join(tmpdir(), "automations-work-"))));
	let server: TestServer = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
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
	const onMine = <T>(
		who: PiRoamPrincipal,
		act: (mine: Reference<typeof Mine>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	) => as(who, async (ctx) => act(await ctx.get(Mine, {}), ctx));
	const list = (who: PiRoamPrincipal = owner) =>
		onMine(who, async (mine, ctx) => (await mine.list({}, ctx)).automations);
	const setDefaults = (fields: object) =>
		as(owner, async (ctx) => {
			const things = await ctx.get(ThingsList, { workspace: place, kind: SessionDefaultsKind.name, from: "" });
			const { rows } = await until(things.list, (found) => found.rows.length > 0, within("the defaults", ctx));
			const at = { workspace: place, thing: idOf(SessionDefaultsKind, rows.at(-1)!)! };
			const defaults = await ctx.get(SessionDefaultsKind.contract, at);
			await withTicks(defaults, "edit")!.setFields(fields, ctx);
		});
	const onReminders = <T>(
		who: PiRoamPrincipal,
		act: (mine: Reference<typeof MyReminders>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	) => as(who, async (ctx) => act(await ctx.get(MyReminders, {}), ctx));
	const pi = {
		onReminders,
		reminders: (who: PiRoamPrincipal = owner) =>
			onReminders(who, async (mine, ctx) => (await mine.list({}, ctx)).reminders),
		remind: (text: string, when: ReminderDraft["when"], who: PiRoamPrincipal = owner) =>
			onReminders(who, async (mine, ctx) => (await mine.make({ draft: { text, when } }, ctx)).reminder),
		/** Replaces the plugin by this version, its data kept. */
		upgrade: async () => {
			const { dataDir } = server;
			await server.stop(context);
			const now = await pluginCopy();
			await rm(plugin, { recursive: true });
			await cp(now, plugin, { recursive: true });
			await rm(join(now, ".."), { recursive: true });
			server = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER], dataDir }, context);
		},
		/** Has new sessions in the project work on machine `machine`. */
		defaultMachine: (machine: string) => setDefaults({ location: { kind: "scratch", machine } }),
		root,
		folder,
		/** A project with a folder. */
		place,
		owner,
		as,
		asServer,
		onMine,
		list,
		server: () => server,
		/** A model answering each request with the next of `script`, the last one again and again. */
		model: async (name: string, script: string[]) => ({
			provider: await testModelProvider(server, { workspace: root, by: owner, name, script }, context),
			model: ids.model("faux-1"),
			thinking: "off" as const,
		}),
		/** A folder of its own on this device, which can go and come back. */
		subfolder: async (name: string) => {
			const path = join(folder, name);
			await mkdir(path);
			const machine = await asServer(
				async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId,
			);
			return {
				location: { kind: "folder", location: { machine, folder: ids.folder(path) } } as const,
				remove: () => rm(path, { recursive: true }),
				restore: () => mkdir(path),
			};
		},
		/** What new sessions in the project answer with. */
		defaults: async (script: string[]) => {
			const model = await pi.model("Default", script);
			await setDefaults({ model });
			return model;
		},
		person: (name: string, where: WorkspaceId, role: Exclude<Role, "none"> = "editor") =>
			person(server, { name, in: [where], role }, context),
		setRole: (who: PagePerson, where: WorkspaceId, role: Role | "none") =>
			as(owner, async (ctx) => {
				const share = withTicks(await ctx.get(Workspace, { workspace: where }), "share")!;
				await share.setRole({ party: { kind: "person", person: who.person }, role }, ctx);
			}),
		makeSession: (
			name: string,
			input: object,
			where: WorkspaceId = place,
			maker: PagePerson = owner,
		): Promise<SessionId> =>
			asServer(async (ctx) => {
				const things = await ctx.get(Things, {});
				return sessionOf(
					(
						await makeWorkspace(
							things,
							SessionWorkspace,
							{ workspace: where, name, input, by: { kind: "person", person: maker.person } },
							ctx,
						)
					).workspace,
				);
			}),
		sessionsIn: (where: WorkspaceId = place) =>
			asServer(async (ctx) => {
				const watch = await (await ctx.get(Workspace, { workspace: where })).children.watch(ctx);
				await watch.stop();
				return watch.value.rows.map(({ workspace, name }) => ({ session: sessionOf(workspace), name }));
			}),
		archive: (session: SessionId, archived: boolean, where: WorkspaceId = place) =>
			as(owner, async (ctx) => {
				const at = withTicks(await ctx.get(Workspace, { workspace: where }), "move")!;
				await at.archiveWorkspace({ workspace: session as unknown as WorkspaceId, archived }, ctx);
			}),
		delete: (session: SessionId, where: WorkspaceId = place) =>
			as(owner, async (ctx) => {
				const at = withTicks(await ctx.get(Workspace, { workspace: where }), "move")!;
				await at.removeWorkspace({ workspace: session as unknown as WorkspaceId }, ctx);
			}),
		removeThing: (thing: ThingId) =>
			asServer(async (ctx) => void (await (await ctx.get(Things, {})).remove({ thing }, ctx))),
		say: (session: SessionId, text: string) =>
			asServer(async (ctx) => {
				const author = { kind: "person", person: owner.person, name: "Ana" } as const;
				await (await ctx.get(SessionControl, { session })).send({ text, author, requestId: text }, ctx);
			}),
		/** Everything in session `session`'s main conversation, as text, oldest first. */
		transcript: (session: SessionId): Promise<string> =>
			as(owner, async (ctx) => {
				const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
				const [row] = (await until(things.list, (found) => found.rows.length > 0, within("the agent", ctx))).rows;
				const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
				const main = (await until(agent.main, (key) => key !== null, within("main", ctx)))!;
				const feed = withTicks(await ctx.get(AgentConversation, { session, conversation: main }), "read")!;
				const { items } = await feed.entries({ limit: 100, order: "ascending" }, ctx);
				return (items as EntryRecord[]).map((entry) => JSON.stringify(entry.model ?? null)).join("\n");
			}),
		make: (draft: Partial<Draft> & { target: Target }, who: PiRoamPrincipal = owner) =>
			onMine(who, async (mine, ctx) => (await mine.make({ draft: { ...DRAFT, ...draft } }, ctx)).automation),
		row: async (automation: AutomationId, who: PiRoamPrincipal = owner): Promise<AutomationRow> => {
			const found = (await list(who)).find((row) => row.automation === automation);
			if (found === undefined) throw new Error(`no automation ${automation}`);
			return found;
		},
		runs: (automation: AutomationId, who: PiRoamPrincipal = owner): Promise<RunRow[]> =>
			onMine(who, async (mine, ctx) => (await mine.runs({ automation }, ctx)).runs),
		runNow: (automation: AutomationId, who: PiRoamPrincipal = owner) =>
			onMine(who, async (mine, ctx) => (await mine.runNow({ automation }, ctx)).run),
		/** Waits until its newest run ended, `count` of them there; answers it. */
		ended: (automation: AutomationId, count = 1): Promise<RunRow> =>
			eventually(`run ${count} of ${automation}`, async () => {
				const runs = await pi.runs(automation);
				return runs.length >= count && runs[0]!.endedAt !== 0 && runs[0];
			}),
		/** Has the server look at its clock now, as its timer does within half a minute. */
		look: () => asServer(async (ctx) => void (await (await ctx.get(Engine, {})).look({}, ctx))),
		store: <T>(act: (store: Reference<typeof AutomationStore>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
			asServer(async (ctx) => act(await ctx.get(AutomationStore, {}), ctx)),
		restart: async () => {
			server = await server.restart(context);
		},
		/** Stops it, runs `off`, and starts it again. */
		whileOff: async (off: () => void) => {
			const { dataDir } = server;
			await server.stop(context);
			off();
			server = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER], dataDir }, context);
		},
		close: async () => {
			await server.close(context);
			clock.reset();
			await rm(join(plugin, ".."), { recursive: true, force: true });
			await rm(folder, { recursive: true, force: true });
		},
	};
	return pi;
}

/** What a draft of the tests says where they don't. */
export const DRAFT = {
	name: "News",
	task: "Look at the news",
	when: { kind: "every", minutes: 60 },
	/** Off: the tests of it say so. */
	archive: false,
} as const;

/** A new session for each run in place `place`, as its defaults say. */
export const fresh = (place: WorkspaceId): Target => ({ kind: "new", place, location: null, model: null });
export const wake = (session: SessionId): Target => ({ kind: "session", session });

/** The model's answer that runs `code` as a script. */
export const script = (code: string) => callAnswer("codemode", { code });

/** Asks `look` until it answers something, for at most `seconds`. */
export async function eventually<T>(
	what: string,
	look: () => Promise<T | undefined | null | false>,
	seconds = 60,
): Promise<T> {
	const end = realNow() + seconds * 1_000;
	while (realNow() < end) {
		const found = await look();
		if (found) return found;
		await new Promise((done) => setTimeout(done, 100));
	}
	throw new Error(`${what}: not within ${seconds} s`);
}
