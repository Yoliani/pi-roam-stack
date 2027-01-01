// A throwaway Pi with the plugin, the scripted models and what the tests do with its sessions.

import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
	BACKGROUND_CONTEXT as context,
	sessionOf,
	type ThingId,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, owner, type PagePerson, type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { TitleDesk, type TitleSettings, TitlesKind, type Written } from "../contract.ts";
import { ScriptedProvider } from "./models/contract.ts";
import { pluginCopy } from "./plugin-copy.ts";

export const MODELS_PLUGIN = resolve(import.meta.dirname, "models");

/** What a title request was, as the scripted model logged it. */
export type Asked = { model: string; reasoning: string; system: string; content: string };

export type Made = {
	/** Pi's own Chat titles settings. */
	readonly settings: ThingId;
	readonly pi: WorkspaceId;
	readonly provider: ProviderId;
	/** A new session on the scripted chat model. `name`: a name someone gave, else the first message names it. */
	session(name?: string): Promise<WorkspaceId>;
	/** Sends `text` to the session's agent and waits for its answer. */
	say(session: WorkspaceId, text: string): Promise<void>;
	name(session: WorkspaceId): Promise<string>;
	rename(session: WorkspaceId, name: string): Promise<void>;
	/** The name once it is `expected`. */
	named(session: WorkspaceId, expected: string): Promise<string>;
};

export async function furnish(server: TestServer, by: PagePerson, folder: string): Promise<Made> {
	const author = { kind: "person", person: by.person } as const;
	const { pi, settings, provider, machine } = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const place = await things.pi({}, ctx);
		const one = async (kind: string) => (await ctx.get(OneThing, { kind: kind as never })).thing.value as ThingId;
		const made = { workspace: place, name: "Scripted", input: {}, by: author };
		return {
			pi: place,
			provider: (await makeThing(things, ScriptedProvider, made, ctx)).thing as ProviderId,
			settings: await one(TitlesKind.name),
			machine: (await one(ThisDevice.name)) as MachineId,
		};
	}, context);
	return { pi, settings, provider, ...acts(server, by, { pi, provider, machine, folder }) };
}

type Places = { pi: WorkspaceId; provider: ProviderId; machine: MachineId; folder: string };

/** The acts on `server`'s sessions: again after a restart. */
export function acts(server: TestServer, by: PagePerson, { pi, provider, machine, folder }: Places) {
	const author = { kind: "person", person: by.person } as const;
	const workspace = async <T>(session: WorkspaceId, act: (own: Awaited<ReturnType<typeof get>>) => Promise<T> | T) => {
		const own = await get(session);
		return act(own);
	};
	const get = async (session: WorkspaceId) =>
		(await server.client(by, context)).get(Workspace, { workspace: session }, context);
	const name = (session: WorkspaceId) => workspace(session, (own) => own.info.value.name);
	return {
		session: (given?: string) =>
			server.host.root(async (ctx) => {
				const input = {
					model: { provider, model: ids.model("chat"), thinking: "off" as const },
					location: { kind: "folder" as const, location: { machine, folder: ids.folder(folder) } },
					...(given === undefined ? { nameFromFirstMessage: true } : {}),
				};
				const made = { workspace: pi, name: given ?? "Session", input, by: author };
				return (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made as never, ctx)).workspace;
			}, context),
		say: (session: WorkspaceId, text: string) =>
			server.host.root(async (ctx) => {
				const control = await ctx.get(SessionControl, { session: sessionOf(session) });
				const read = () => control.answer({ entries: 100 }, ctx);
				const before = (await read()).answers.at(-1)?.at ?? 0;
				await control.send({ text, author: { ...author, name: by.name }, requestId: crypto.randomUUID() }, ctx);
				for (;;) {
					const { state, answers } = await read();
					if (state === "idle" && (answers.at(-1)?.at ?? 0) > before) return;
					await pause(30);
				}
			}, context),
		name,
		rename: (session: WorkspaceId, to: string) =>
			workspace(session, async (own) => {
				await withTicks(own, "rename")!.setName({ name: to }, context);
			}),
		named: (session: WorkspaceId, expected: string) =>
			until(
				async () => (await name(session)) === expected,
				expected,
				() => name(session),
			),
	};
}

export const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function until<T>(done: () => Promise<boolean>, wanted: string, now: () => Promise<T>): Promise<T> {
	const end = Date.now() + 30_000;
	while (!(await done())) {
		if (Date.now() > end) throw new Error(`waited for ${wanted}, it is ${await now()}`);
		await pause(30);
	}
	return now();
}

/** The title requests logged in `file`. */
export async function asked(file: string): Promise<Asked[]> {
	const text = await readFile(file, "utf8").catch(() => "");
	return text
		.split("\n")
		.filter(Boolean)
		.map((line) => JSON.parse(line) as Asked);
}

export async function askedTimes(file: string, count: number): Promise<Asked[]> {
	await until(
		async () => (await asked(file)).length >= count,
		`${count} requests`,
		() => asked(file).then((all) => all.length),
	);
	return asked(file);
}

export type World = Made & {
	readonly server: TestServer;
	readonly owner: PagePerson;
	readonly folder: string;
	/** A file of the world's folder, for a model's [log=] and [wait=]. */
	file(name: string): string;
	/** Lets a model's [wait=`path`] answer. */
	release(path: string): Promise<void>;
	set(change: Partial<TitleSettings>): Promise<void>;
	write(session: WorkspaceId, as?: PagePerson): Promise<Written>;
	/** Restarts the server and its workers, on the same data. */
	restart(): Promise<World>;
	close(): Promise<void>;
};

export async function world(): Promise<World> {
	// Short: a file's path goes into a message, whose start is the session's name.
	const folder = await realpath(await mkdtemp(join(tmpdir(), "t-")));
	const plugin = await pluginCopy(resolve(import.meta.dirname, ".."), await mkdtemp(join(folder, "plugin-")));
	const server = await testServer({ plugins: [plugin, MODELS_PLUGIN] }, context);
	const by = await owner(server, context);
	return over(server, by, folder, await furnish(server, by, folder));
}

function over(server: TestServer, by: PagePerson, folder: string, made: Made): World {
	const client = (as: PagePerson) => server.client(as, context);
	return {
		...made,
		server,
		owner: by,
		folder,
		file: (name) => join(folder, name),
		release: (path) => writeFile(path, ""),
		set: async (change) => {
			const held = await (await client(by)).get(
				TitlesKind.contract,
				{ workspace: made.pi, thing: made.settings },
				context,
			);
			if (change.on !== undefined) await held.setOn!({ on: change.on }, context);
			if (change.model !== undefined) await held.setModel!({ model: change.model }, context);
		},
		write: async (session, as = by) => {
			const desk = await (await client(as)).get(TitleDesk, {}, context);
			return desk.write!({ session: sessionOf(session) }, context);
		},
		restart: async () => {
			const next = await server.restart(context);
			const machine = await next.host.root(
				async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name as never })).thing.value as MachineId,
				context,
			);
			const again = { pi: made.pi, provider: made.provider, machine, folder };
			return over(next, by, folder, { ...made, ...acts(next, by, again) });
		},
		close: async () => {
			await server.close(context).catch(() => {});
			await rm(folder, { recursive: true, force: true });
		},
	};
}
