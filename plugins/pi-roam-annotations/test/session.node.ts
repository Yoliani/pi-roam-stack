// What the page tests need of the test process: a session with a scripted model, and what is said in it.
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	type PersonId,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { caseServer, ids, testModelProvider, within } from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";

type Person = { readonly person: PersonId; readonly name: string };
const signedIn = ({ person, name }: Person) => ({ kind: "person", person, name }) as const;

/** A new session of `by` in `workspace`, its model answering `script` in turn, and its main conversation. */
export async function makeSession(workspace: WorkspaceId, by: Person, script: readonly string[]) {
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

/** `by` says each of `words` in turn, each after the answer to the one before; back once all are answered. */
export async function say(session: SessionId, conversation: ConversationKey, by: Person, words: readonly string[]) {
	await (await caseServer().client(signedIn(by), context)).root(async (ctx) => {
		const feed = await ctx.get(AgentConversation, { session, conversation });
		const { view } = withTicks(feed, "read")!;
		const answers = (now: unknown) =>
			(now as ConversationView | null)?.entries.filter(({ kind }) => kind === "pi.assistant").length ?? 0;
		for (const part of words) {
			const before = answers(await until(view, (now) => now !== null, ctx));
			await withTicks(feed, "send")!.submit({ parts: [part], whenBusy: "steer", requestId: uuidv7() }, ctx);
			await until(view, (now) => answers(now) > before, within("the answer", ctx));
		}
	}, context);
}
