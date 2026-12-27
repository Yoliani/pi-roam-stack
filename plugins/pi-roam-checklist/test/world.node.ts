// What a page test does in the test's process, on the case's server: a session with a list, and how its agent stands.
import {
	BACKGROUND_CONTEXT as context,
	epochNow,
	type PersonId,
	type PluginName,
	Question,
	type SessionId,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, setRowFacts, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { agentAsks, callAnswer, caseServer, ids, owner, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { CHANGE_TOOL, SET_TOOL } from "../contract.ts";

/** A session whose agent called `set` with each list of `sets` and then `change` with each of `changes`, and rests. */
export async function sessionWith(
	workspace: WorkspaceId,
	person: PersonId | null,
	sets: string[][],
	changes: { [field: string]: string | number }[][] = [],
): Promise<SessionId> {
	const server = caseServer();
	const script = [
		...sets.map((steps) => callAnswer(SET_TOOL, { steps })),
		...changes.map((steps) => callAnswer(CHANGE_TOOL, { steps })),
		"That is all for now.",
	];
	const by = await owner(server, context);
	const provider = await testModelProvider(server, { workspace, by, name: "Script", script }, context);
	return server.host.root(async (ctx) => {
		const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" as const } };
		// Whoever makes one is its Admin.
		const maker =
			person === null
				? { kind: "plugin" as const, plugin: "edgardo.checklist" as PluginName }
				: { kind: "person" as const, person };
		const made = { workspace, name: "Shop", input, by: maker };
		const session = sessionOf(
			(await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace,
		);
		const control = await ctx.get(SessionControl, { session });
		const author = { kind: "person", person: by.person, name: "Ana" } as const;
		await control.send({ text: "Go", author, requestId: "go" }, ctx);
		for (;;) {
			const { answers, state } = await control.answer({ entries: 1 }, ctx);
			if (state === "idle" && answers.length > 0) return session;
			await new Promise((next) => setTimeout(next, 50));
		}
	}, context);
}

/** Has every list show the session with `busy` conversations at work, as its worker's report does. */
export async function works(session: SessionId, busy: number): Promise<void> {
	await caseServer().host.root(async (ctx) => {
		const facts = {
			row: session,
			touchedAt: epochNow(),
			attention: busy > 0 ? ("working" as const) : ("none" as const),
			summary: { run: busy > 0 ? "busy" : "idle", busy, answeredAt: epochNow(), main: "1" },
		};
		await setRowFacts(await ctx.get(Things, {}), SessionWorkspace, facts as never, ctx);
	}, context);
}

export async function asks(session: SessionId): Promise<void> {
	await agentAsks(
		caseServer().host,
		session,
		Question,
		{ input: { question: "Which shop?" }, why: "Two are there" } as never,
		context,
	);
}
