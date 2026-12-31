// What the page tests need of the test process: a session with a scripted model, and what is said in it.
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	type PersonId,
	sessionOf,
	ThingsList,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { caseServer, ids, testModelProvider, within } from "@earendil-works/pi-roam/v1/testing";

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
