// What the page tests need of the test process: a chat with a scripted model, a guest, and its words in that chat.
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	type PersonId,
	type SessionId,
	sessionOf,
	type ThingId,
	ThingsList,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { caseServer, ids, testModelProvider, within } from "@earendil-works/pi-roam/v1/testing";
import { ChatWorker } from "../contract.ts";

type Person = { readonly person: PersonId; readonly name: string };
const signedIn = ({ person, name }: Person) => ({ kind: "person", person, name }) as const;

/** A new chat of `by` in `workspace`, its model answering `script` in turn. */
export async function makeChat(workspace: WorkspaceId, by: Person, script: readonly string[]) {
	const server = caseServer();
	const provider = await testModelProvider(server, { workspace, by: signedIn(by) as never, script }, context);
	const session = await server.host.root(async (ctx) => {
		const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" as const } };
		const made = { workspace, name: "Shop", input, by: { kind: "person", person: by.person } } as const;
		return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace);
	}, context);
	const conversation = await (await server.client(signedIn(by), context)).root(async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
		return (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
	}, context);
	return { session, conversation };
}

/** A guest's words in a chat, as the door puts them there. */
export async function saidBy(session: SessionId, guest: ThingId, name: string, text: string): Promise<void> {
	await caseServer().host.root(async (ctx) => {
		await (await ctx.get(ChatWorker, { session })).post({ guest, name, text, request: "test:1", turn: false }, ctx);
	}, context);
}
