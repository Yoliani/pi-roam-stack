// A throwaway Pi with this plugin and a scripted model: the real server in this process, its session workers in their own.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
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
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { CHANGE_TOOL, type List, SET_TOOL, SessionChecklist } from "../contract.ts";
import { pluginCopy } from "./plugin-copy.ts";

export const sets = (...steps: string[]) => callAnswer(SET_TOOL, { steps });
export const changes = (...steps: { [field: string]: string | number }[]) => callAnswer(CHANGE_TOOL, { steps });

type Own = Reference<typeof SessionChecklist>;
type Edits = NonNullable<ReturnType<typeof editsOf>>;
const editsOf = (own: Own) => withTicks(own, "send");
export const states = (list: List | null) => list?.steps.map(({ text, state }) => `${text}: ${state}`);

export async function testPi() {
	const folder = await mkdtemp(join(tmpdir(), "checklist-"));
	const plugin = await pluginCopy(resolve(import.meta.dirname, ".."), folder);
	let server: TestServer = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	const owner = await machineOwner(server, context);
	const asServer = <T>(act: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) => server.host.root(act, context);
	const root = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const as = async <T>(who: PiRoamPrincipal, act: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> =>
		(await server.client(who, context)).root(act, context);
	const pi = {
		owner,
		/** A session whose model gives the answers of `script` in turn. */
		session: async (name: string, script: string[]): Promise<SessionId> => {
			const provider = await testModelProvider(server, { workspace: root, by: owner, name, script }, context);
			const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" as const } };
			const by = { kind: "person", person: owner.person } as const;
			return asServer(async (ctx) => {
				const made = { workspace: root, name, input, by };
				return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace);
			});
		},
		person: (name: string, session: SessionId | undefined, role: Exclude<Role, "none"> = "editor") =>
			person(server, { name, in: session === undefined ? [] : [session as string as WorkspaceId], role }, context),
		/** What `who` has of the session's list. */
		as: <T>(who: PiRoamPrincipal, session: SessionId, act: (own: Own, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
			as(who, async (ctx) => act(await ctx.get(SessionChecklist, { session }), ctx)),
		edit: (session: SessionId, act: (own: Edits, ctx: Ctx<PiRoamPrincipal>) => Promise<unknown>, who = owner) =>
			pi.as(who, session, (own, ctx) => act(editsOf(own)!, ctx)),
		list: (session: SessionId, done: (list: List | null) => boolean) =>
			pi.as(owner, session, (own, ctx) => until(withTicks(own, "read")!.list, done, ctx)),
		/** The transcript, oldest first. */
		entries: (session: SessionId): Promise<EntryRecord[]> =>
			as(owner, async (ctx) => {
				const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
				const [row] = (await until(things.list, (found) => found.rows.length > 0, ctx)).rows;
				const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
				const conversation = (await until(agent.main, (key) => key !== null, ctx))!;
				const feed = withTicks(await ctx.get(AgentConversation, { session, conversation }), "read")!;
				return (await feed.entries({ limit: 100, order: "ascending" }, ctx)).items as EntryRecord[];
			}),
		/** Sends `text` and waits until the agent answered `answer`. */
		say: async (session: SessionId, text: string, answer: string): Promise<EntryRecord[]> => {
			await asServer(async (ctx) => {
				const author = { kind: "person", person: owner.person, name: "Ana" } as const;
				await (await ctx.get(SessionControl, { session })).send({ text, author, requestId: text }, ctx);
			});
			return pi.until(session, (entries) =>
				entries.some(({ kind, model }) => kind === "pi.assistant" && JSON.stringify(model).includes(answer)),
			);
		},
		until: async (session: SessionId, done: (entries: EntryRecord[]) => boolean): Promise<EntryRecord[]> => {
			for (;;) {
				const entries = await pi.entries(session);
				if (done(entries)) return entries;
				await new Promise((next) => setTimeout(next, 100));
			}
		},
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
