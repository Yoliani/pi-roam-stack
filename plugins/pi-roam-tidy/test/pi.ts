// A throwaway Pi with this plugin and a scripted model: the real server in this process, its session workers processes
// of their own. The server's clock can be moved on (`clock`), as the days a session rests. Beside it, stand-ins for a
// captain's place and for a plugin whose timers wake sessions (`fakes/`).

import { cp, mkdtemp, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	MyMarks,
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
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import {
	ReadAt,
	SessionControl,
	SessionDefaultsKind,
	type SessionSummary,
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
import { Engine } from "../engine.ts";
import { type Job, Mine, type Row, type RuleTerms, type Scope } from "../own.ts";
import type { Reason } from "../reasons.ts";
import { SNOOZED, TERMS } from "../snoozes.ts";
import { TidyStore } from "../store.ts";
import { Captain } from "./fakes/captains/contract.ts";

const HERE = fileURLToPath(new URL("../", import.meta.url));
export const DAY = 24 * 60 * 60_000;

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

/** What the stand-in for Automations says: `fakes/timers/server.ts`. */
export const timers = { sessions: new Set<string>() };
Object.assign(globalThis, { tidyTestWakes: timers });

/** What the stand-in for Shell says: `fakes/shell/server.ts`. */
export const commands = { sessions: new Set<string>(), fails: false };
Object.assign(globalThis, { tidyTestCommands: commands });

/** Whether the stand-in for the Machines sidebar starts without its marks: `fakes/machines/server.ts`. */
const sidebarNow = { fails: false };
Object.assign(globalThis, { tidyTestSidebar: sidebarNow });

/** The plugin's own files in a folder of their own: a plugin root may not hold Pi's plugins, which node_modules does. */
export async function pluginCopy(): Promise<string> {
	const copy = join(await mkdtemp(join(tmpdir(), "tidy-")), "tidy");
	for (const name of await readdir(HERE))
		if (/\.(ts|tsx|css|json|md)$/.test(name) && name !== "package-lock.json")
			await cp(join(HERE, name), join(copy, name));
	return copy;
}

export type TestPi = Awaited<ReturnType<typeof testPi>>;
type Root = Ctx<PiRoamPrincipal>;

export async function testPi({
	speaks = true,
	hasShell = false,
	sidebar,
}: {
	readonly speaks?: boolean;
	readonly hasShell?: boolean;
	/** The version of the Machines sidebar beside it, or one that is broken; left out: none. */
	readonly sidebar?: "0.6.0" | "0.7.0" | "broken";
} = {}) {
	timers.sessions.clear();
	commands.sessions.clear();
	commands.fails = false;
	sidebarNow.fails = sidebar === "broken";
	const plugin = await pluginCopy();
	const folder = ids.folder(await realpath(await mkdtemp(join(tmpdir(), "tidy-work-"))));
	const fakes = join(plugin, "..", "fakes");
	await cp(join(HERE, "test/fakes"), fakes, { recursive: true });
	// An older one says nothing.
	const manifest = join(fakes, "timers/plugin.json");
	if (!speaks) await writeFile(manifest, (await readFile(manifest, "utf8")).replace("0.1.3", "0.1.2"));
	const machines = join(fakes, "machines");
	if (sidebar === "0.6.0") {
		const older = join(machines, "plugin.json");
		await writeFile(older, (await readFile(older, "utf8")).replace("0.7.0", sidebar));
	}
	const shell = hasShell ? [join(fakes, "shell")] : [];
	const plugins = [
		plugin,
		join(fakes, "captains"),
		join(fakes, "timers"),
		...shell,
		...(sidebar === undefined ? [] : [machines]),
		TEST_MODEL_PROVIDER,
	];
	let server: TestServer = await testServer({ plugins }, context);
	const owner: PagePerson = await machineOwner(server, context);
	const by = { kind: "person", person: owner.person } as const;
	const asServer = <T>(act: (ctx: Root) => Promise<T>) => server.host.root(act, context);
	const as = async <T>(who: PiRoamPrincipal, act: (ctx: Root) => Promise<T>): Promise<T> =>
		(await server.client(who, context)).root(act, context);
	const root = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const make = (kind: typeof Project | typeof Captain, workspace: WorkspaceId, name: string, input: object) =>
		asServer(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						kind as typeof Project,
						{ workspace, name, input, by } as never,
						ctx,
					)
				).workspace,
		);
	const place = await make(Project, root, "webshop", { folder });
	const onMine = <T>(who: PiRoamPrincipal, act: (mine: Reference<typeof Mine>, ctx: Root) => Promise<T>) =>
		as(who, async (ctx) => act(await ctx.get(Mine, {}), ctx));
	const factsOf = (session: SessionId) =>
		asServer(
			async (ctx) =>
				(await (await ctx.get(Things, {})).factsOf({ rows: [session as unknown as WorkspaceId] }, ctx))[0],
		);
	const pi = {
		root,
		folder,
		/** A project with a folder. */
		place,
		owner,
		as,
		asServer,
		onMine,
		server: () => server,
		project: (name: string) => make(Project, root, name, { folder }),
		captain: (name: string) => make(Captain, root, name, {}),
		/** A model answering each request with the next of `script`, the last one again and again. */
		model: async (name: string, script: string[]) => ({
			provider: await testModelProvider(server, { workspace: root, by: owner, name, script }, context),
			model: ids.model("faux-1"),
			thinking: "off" as const,
		}),
		person: (name: string, where: WorkspaceId, role: Exclude<Role, "none"> = "editor") =>
			person(server, { name, in: [where], role }, context),
		setRole: (who: PagePerson, where: WorkspaceId, role: Role | "none") =>
			as(owner, async (ctx) => {
				const share = withTicks(await ctx.get(Workspace, { workspace: where }), "share")!;
				await share.setRole({ party: { kind: "person", person: who.person }, role }, ctx);
			}),
		/** A session in which nobody ever said anything. */
		session: (name: string, where: WorkspaceId = place, input: object = { model: null }): Promise<SessionId> =>
			asServer(async (ctx) => {
				const things = await ctx.get(Things, {});
				return sessionOf(
					(await makeWorkspace(things, SessionWorkspace, { workspace: where, name, input, by }, ctx)).workspace,
				);
			}),
		say: (session: SessionId, text: string) =>
			asServer(async (ctx) => {
				const author = { kind: "person", person: owner.person, name: "Ana" } as const;
				await (await ctx.get(SessionControl, { session })).send({ text, author, requestId: text }, ctx);
			}),
		factsOf,
		/** Waits until its run is over, and answers how. */
		rested: (session: SessionId) =>
			eventually(`the end of ${session}`, async () => {
				const facts = await factsOf(session);
				const summary = facts?.summary as SessionSummary | null | undefined;
				const over = summary != null && summary.run !== "busy" && summary.busy === 0;
				return over && (summary.answeredAt > 0 || summary.run === "failed") && summary;
			}),
		mark: (session: SessionId, mark: string, value: unknown, who: PiRoamPrincipal = owner) =>
			as(who, async (ctx) => {
				const row = session as unknown as WorkspaceId;
				await (await ctx.get(MyMarks, {})).set({ workspace: row, row, mark, value }, ctx);
			}),
		/** Snoozes it as that sidebar does, until `until` (`0`: until it needs them); `terms`: its own words instead. */
		snooze: async (session: SessionId, until: number, who: PiRoamPrincipal = owner, terms?: unknown) => {
			const said = terms ?? { kind: "until", at: Date.now(), until, answered: 0 };
			await pi.mark(session, TERMS, typeof said === "string" ? said : JSON.stringify(said), who);
			await pi.mark(session, SNOOZED, true, who);
		},
		/** Its person opened it: the snooze is over and leaves nothing. */
		opened: async (session: SessionId, who: PiRoamPrincipal = owner) => {
			await pi.mark(session, SNOOZED, false, who);
			await pi.mark(session, TERMS, "", who);
		},
		/** Its person has seen all of it. */
		read: async (session: SessionId, who: PiRoamPrincipal = owner) => {
			const { answeredAt } = (await factsOf(session))!.summary as SessionSummary;
			await pi.mark(session, ReadAt.name, answeredAt, who);
		},
		/** A session that answered `script`, read by its person. */
		answered: async (name: string, script: string[], where: WorkspaceId = place) => {
			const session = await pi.session(name, where, { model: await pi.model(name, script) });
			await pi.say(session, `Go, ${name}`);
			await pi.rested(session);
			await pi.read(session);
			return session;
		},
		archived: (session: SessionId) =>
			asServer(async (ctx) => {
				const things = await ctx.get(Things, {});
				return (await things.archivedOf({ workspaces: [session as unknown as WorkspaceId] }, ctx))[0]?.archived;
			}),
		setArchived: (session: SessionId, archived: boolean, where: WorkspaceId = place) =>
			as(owner, async (ctx) => {
				const at = withTicks(await ctx.get(Workspace, { workspace: where }), "move")!;
				await at.archiveWorkspace({ workspace: session as unknown as WorkspaceId, archived }, ctx);
			}),
		/** What the list says of `session`; `undefined`: it isn't in it. */
		why: async (session: SessionId, who: PiRoamPrincipal = owner): Promise<readonly Reason[] | undefined> =>
			(await pi.look({ kind: "all" }, who)).find((row) => row.session === session)?.why,
		look: (scope: Scope = { kind: "all" }, who: PiRoamPrincipal = owner): Promise<Row[]> =>
			onMine(who, async (mine, ctx) => (await mine.look({ scope }, ctx)).rows),
		/** Archives these by hand, agreeing to `accepted` of each, and waits for the end. */
		archive: async (
			sessions: readonly SessionId[],
			accepted: Reason[] = [],
			who: PagePerson = owner,
		): Promise<Job> => {
			const batch = `batch-${realNow()}-${Math.random()}`;
			const picks = sessions.map((session) => ({ session, accepted }));
			await onMine(who, (mine, ctx) => mine.archive({ batch, by: "hand", picks }, ctx));
			return pi.job(batch, who);
		},
		job: (batch: string, who: PagePerson = owner): Promise<Job> =>
			onMine(
				who,
				async (mine, ctx) =>
					(await until(mine.job, (job) => job?.batch === batch && job.over, within("the archive", ctx)))!,
			),
		rule: (who: PiRoamPrincipal = owner) => onMine(who, (mine, ctx) => mine.rule({}, ctx)),
		turnOn: (terms: RuleTerms = { days: 7, places: null }, who: PiRoamPrincipal = owner) =>
			onMine(who, async (mine, ctx) => void (await mine.turnOn(terms, ctx))),
		history: (who: PiRoamPrincipal = owner) =>
			onMine(who, (mine, ctx) => mine.history({ limit: 100, archived: false, batch: null }, ctx)),
		/** Has the server look after the rules now, as its timer does each hour. */
		tick: () => asServer(async (ctx) => void (await (await ctx.get(Engine, {})).look({}, ctx))),
		store: <T>(act: (store: Reference<typeof TidyStore>, ctx: Root) => Promise<T>) =>
			asServer(async (ctx) => act(await ctx.get(TidyStore, {}), ctx)),
		setDefaults: (fields: object) =>
			as(owner, async (ctx) => {
				const things = await ctx.get(ThingsList, { workspace: place, kind: SessionDefaultsKind.name, from: "" });
				const { rows } = await until(things.list, (found) => found.rows.length > 0, within("the defaults", ctx));
				const at = { workspace: place, thing: idOf(SessionDefaultsKind, rows.at(-1)!)! };
				await withTicks(await ctx.get(SessionDefaultsKind.contract, at), "edit")!.setFields(fields, ctx);
			}),
		restart: async () => {
			server = await server.restart(context);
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
