// What the page tests need of the test process: a session as its server makes one.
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
import { caseServer, within } from "@earendil-works/pi-roam/v1/testing";

/** A new session called `name` in `workspace`, by `person`, and its main conversation. */
export async function makeSession(workspace: WorkspaceId, name: string, person: PersonId, personName: string) {
	const server = caseServer();
	const session = await server.host.root(async (ctx) => {
		const place = { workspace, name, input: {}, by: { kind: "person", person } } as const;
		return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, place, ctx)).workspace);
	}, context);
	const asPerson = await server.client({ kind: "person", person, name: personName }, context);
	const conversation = await asPerson.root(async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
		const thing = row && idOf(AgentKind, row);
		if (!thing) throw new Error("the session has no agent");
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing });
		const main = await until(agent.main, (key) => key !== null, within("the main conversation", ctx));
		if (!main) throw new Error("the session has no main conversation");
		return main;
	}, context);
	return { session, conversation };
}
