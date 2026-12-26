// A throwaway Pi with the plugin, the scripted models and a session whose agent can't see.

import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { BACKGROUND_CONTEXT as context, sessionOf, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, owner, type PagePerson, type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { type VisionId, VisionKind } from "../contract.ts";
import { ScriptedProvider } from "./models/contract.ts";
import { png } from "./pictures.ts";
import { pluginCopy } from "./plugin-copy.ts";

export const MODELS_PLUGIN = resolve(import.meta.dirname, "models");

export type World = {
	readonly server: TestServer;
	readonly owner: PagePerson;
	readonly pi: WorkspaceId;
	/** Pi's own Vision settings. */
	readonly vision: VisionId;
	readonly provider: ProviderId;
	readonly machine: MachineId;
	/** Where the sessions work, with `shot.png` (40 × 30) and `tall.png` (100 × 5000). */
	readonly folder: string;
	/** A session on `model` of `from` (the world's provider). */
	session(model?: string, from?: ProviderId): Promise<WorkspaceId>;
	/** Another scripted provider, one with connection settings of its own. */
	configured(): Promise<ProviderId>;
	/** Sends `text` to the session's agent; answers its final answer. */
	say(session: WorkspaceId, text: string): Promise<string>;
	/** The first of the agent's answers that has `words`, once there is one. */
	heard(session: WorkspaceId, words: RegExp): Promise<string>;
	close(): Promise<void>;
};

export async function world(): Promise<World> {
	const folder = await realpath(await mkdtemp(join(tmpdir(), "vision-")));
	const plugin = await pluginCopy(resolve(import.meta.dirname, ".."), await mkdtemp(join(folder, "plugin-")));
	const server = await testServer({ plugins: [plugin, MODELS_PLUGIN] }, context);
	const by = await owner(server, context);
	return { ...(await furnish(server, by, folder)), close: () => close(server, folder) };
}

async function close(server: TestServer, folder: string) {
	await server.close(context);
	await rm(folder, { recursive: true, force: true });
}

/** Fills `server` with the provider and the pictures. */
export async function furnish(server: TestServer, by: PagePerson, folder: string): Promise<Omit<World, "close">> {
	await writeFile(join(folder, "shot.png"), png(40, 30));
	await writeFile(join(folder, "tall.png"), png(100, 5000));
	const author = { kind: "person", person: by.person } as const;
	const { pi, vision, provider, machine } = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const place = await things.pi({}, ctx);
		const made = { workspace: place, name: "Scripted", input: {}, by: author };
		const one = async (kind: string) => (await ctx.get(OneThing, { kind: kind as never })).thing.value as ThingId;
		return {
			pi: place,
			provider: (await makeThing(things, ScriptedProvider, made, ctx)).thing as ProviderId,
			vision: (await one(VisionKind.name)) as VisionId,
			machine: (await one(ThisDevice.name)) as MachineId,
		};
	}, context);
	return {
		server,
		owner: by,
		pi,
		vision,
		provider,
		machine,
		folder,
		configured: () =>
			server.host.root(async (ctx) => {
				const made = { workspace: pi, name: "Gateway", input: { configured: true }, by: author };
				return (await makeThing(await ctx.get(Things, {}), ScriptedProvider, made, ctx)).thing as ProviderId;
			}, context),
		session: (model = "blind", from = provider) =>
			server.host.root(async (ctx) => {
				const input = {
					model: { provider: from, model: ids.model(model), thinking: "off" as const },
					location: { kind: "folder" as const, location: { machine, folder: ids.folder(folder) } },
				};
				const made = { workspace: pi, name: "Pictures", input, by: author };
				return (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made as never, ctx)).workspace;
			}, context),
		heard: (session, words) =>
			server.host.root(async (ctx) => {
				const control = await ctx.get(SessionControl, { session: sessionOf(session) });
				for (;;) {
					const { answers } = await control.answer({ entries: 100 }, ctx);
					const found = answers.find(({ text }) => words.test(text));
					if (found !== undefined) return found.text;
					await new Promise((done) => setTimeout(done, 50));
				}
			}, context),
		say: (session, text) =>
			server.host.root(async (ctx) => {
				const control = await ctx.get(SessionControl, { session: sessionOf(session) });
				const read = () => control.answer({ entries: 100 }, ctx);
				// By time: only the newest 100 entries are read, so their number stops growing.
				const before = (await read()).answers.at(-1)?.at ?? 0;
				await control.send({ text, author: { ...author, name: by.name }, requestId: crypto.randomUUID() }, ctx);
				for (;;) {
					const { state, answers } = await read();
					const newest = answers.at(-1);
					if (state === "idle" && newest !== undefined && newest.at > before) return newest.text;
					await new Promise((done) => setTimeout(done, 50));
				}
			}, context),
	};
}
