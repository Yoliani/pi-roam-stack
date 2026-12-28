// A session's own agent, with a scripted model, and the person it asks.
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	RequestInbox,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { MentionPart } from "@earendil-works/pi-roam/v1/mentions";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	type PagePerson,
	type TestServer,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";

export const READ = `return await tools.mcp__edgardo_gmail__get_thread({ threadId: "t1" });`;

type Setup = { owner: PagePerson; place: WorkspaceId; t: TestServer };

export function sessions(now: () => Setup) {
	const as = async <T>(who: PagePerson, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> =>
		(await now().t.client(who, context)).root(fn, context);
	/** A session of `who`'s own, made as the page does. Its agent runs each `code` in turn, saying "Done." after it. */
	async function chat(who: PagePerson, shared: boolean, ...codes: string[]): Promise<SessionId> {
		const { owner, place, t } = now();
		const script = codes.flatMap((code) => [callAnswer("codemode", { code }), "Done."]);
		const provider = await testModelProvider(t, { workspace: place, by: owner, script }, context);
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		return as(who, async (ctx) => {
			const make = (await ctx.get(Workspace, { workspace: place })).makeWorkspace!;
			return sessionOf(
				(await make({ kind: SessionWorkspace.name, name: "Mail", input: { model, shared } }, ctx)).workspace,
			);
		});
	}
	const says = (who: PagePerson, session: SessionId, parts: readonly (string | MentionPart)[] = ["Go."]) =>
		as(who, async (ctx) => {
			const send = withTicks(await mainOf(session, ctx), "send");
			if (!send) throw new Error("may not write here");
			await send.submit({ parts: [...parts], whenBusy: "steer", requestId: uuidv7() }, ctx);
		});
	/** A session whose agent reads one mail, then says "Done.". */
	async function reading(code = READ): Promise<SessionId> {
		const session = await chat(now().owner, true, code);
		await says(now().owner, session);
		return session;
	}
	async function mainOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
		const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent's row", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
		const main = (await until(agent.main, (key) => key !== null, within("the conversation", ctx)))!;
		return ctx.get(AgentConversation, { session, conversation: main });
	}
	/** What the agent was told, once it is done for the `times`th time. */
	const told = (session: SessionId, who = now().owner, times = 1) =>
		as(who, async (ctx) => {
			const read = withTicks(await mainOf(session, ctx), "read")!;
			const done = (view: ConversationView | null) =>
				(view?.entries.filter(
					(entry) => entry.kind === "pi.assistant" && JSON.stringify(entry.model).includes("Done."),
				).length ?? 0) >= times;
			const view = await until(read.view, (now) => done(now as ConversationView | null), within("the answer", ctx));
			const results = (view as ConversationView).entries.filter((entry) => entry.kind === "pi.tool-result");
			return JSON.stringify(results.at(-1)?.model);
		});
	/** Everything a person sees in the session's conversation. */
	const entriesOf = async (session: SessionId, ctx: Ctx<PiRoamPrincipal>) => {
		const read = withTicks(await mainOf(session, ctx), "read")!;
		const view = await until(read.view, (now) => now !== null, within("the conversation", ctx));
		return (view as ConversationView).entries;
	};
	/** The question a person is asked now, none of `before`. */
	const asked = (...before: string[]) => askedOf(now().owner, ...before);
	const askedOf = (who: PagePerson, ...before: string[]) =>
		as(who, async (ctx) => {
			const inbox = await ctx.get(RequestInbox, {});
			for (let tries = 0; tries < 300; tries++) {
				const row = (await inbox.actionablePage({ limit: 10 }, ctx)).rows.find(
					(one) => !before.includes(one.request),
				);
				if (row) return row.request;
				await new Promise((resolve) => setTimeout(resolve, 50));
			}
			throw new Error("Google's question never came");
		});

	return { asked, askedOf, chat, entriesOf, mainOf, reading, says, told };
}
