// What a page test does in the test's process: a captain made to its end, and the acts of its agents (a proposal,
// progress, what they spent, a question), each signed in as that agent, on the case's server.
import {
	BACKGROUND_CONTEXT as context,
	Question,
	type SessionId,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { agentAsks, caseServer, owner, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { Captain, type CaptainSummary, type GoalTerms } from "../contract.ts";
import { onCrew } from "./pi.ts";

/** A captain "Storefront" in `workspace`, and its chat. It has no purpose, so nothing is sent there. */
export async function makeCaptain(
	workspace: WorkspaceId,
): Promise<{ readonly captain: WorkspaceId; readonly chat: SessionId }> {
	const { person } = await owner(caseServer(), context);
	return caseServer().host.root(async (ctx) => {
		const by = { kind: "person", person } as const;
		const made = { workspace, name: "Storefront", input: { face: "drawn:3" }, by };
		const { workspace: captain } = await makeWorkspace(await ctx.get(Things, {}), Captain, made, ctx);
		// Its documents and its chat come after its make, and are there once its row names the chat.
		const chatIn = (summary: unknown) => (summary as CaptainSummary | null)?.session ?? null;
		const place = await ctx.get(Workspace, { workspace: captain });
		const { summary } = await until(place.activity!, (now) => chatIn(now.summary) !== null, ctx);
		return { captain, chat: chatIn(summary)! };
	}, context);
}

/** Calls the crew thing as the agent of `session` does. */
const asAgent = (
	session: SessionId,
	act: (
		crew: NonNullable<ReturnType<typeof workOf>>,
		ctx: Parameters<Parameters<typeof onCrew>[3]>[1],
	) => Promise<unknown>,
) =>
	onCrew({ server: caseServer }, { kind: "worker", session }, session, async (crew, ctx) => {
		await act(workOf(crew)!, ctx);
	});
const workOf = (crew: Parameters<Parameters<typeof onCrew>[3]>[0]) => withTicks(crew, "work");

/** The captain whose chat is `chat` proposes `terms`, in place of a proposal still open. */
export async function propose(chat: SessionId, terms: GoalTerms): Promise<void> {
	await asAgent(chat, (crew, ctx) => crew.propose({ terms, call: crypto.randomUUID() }, ctx));
}

type Said = { readonly goal: number; readonly value: number; readonly note: string; readonly evidence: string };

export async function progress(chat: SessionId, said: Said): Promise<void> {
	await asAgent(chat, (crew, ctx) => crew.progress({ ...said, call: crypto.randomUUID() }, ctx));
}

/** Crew session `session` says what it spent in all so far; what it says first is what it had spent before it joined. */
export async function tellSpent(session: SessionId, dollars: number, unpriced: boolean): Promise<void> {
	await asAgent(session, (crew, ctx) => crew.tellSpent({ dollars, unpriced }, ctx));
}

/** The agent of `session` asks each of `questions`, one after the other. */
export async function askAll(session: SessionId, questions: readonly string[]): Promise<void> {
	for (const question of questions)
		await agentAsks(caseServer().host, session, Question, { input: { question }, why: "To go on" }, context);
}

/** A model provider in `workspace` whose models have no price. */
export async function makeProvider(workspace: WorkspaceId) {
	return testModelProvider(caseServer(), { workspace, by: await owner(caseServer(), context) }, context);
}

export async function thisDevice(): Promise<MachineId> {
	return caseServer().host.root(
		async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId,
		context,
	);
}

/** The owner approves goal `goal` of `captain` as proposed at `revision`. */
export async function approve(captain: WorkspaceId, goal: number, revision: number, terms: GoalTerms): Promise<void> {
	await onCrew({ server: caseServer }, await owner(caseServer(), context), captain, (crew, ctx) =>
		withTicks(crew, "edit")!.agree({ goal, revision, terms, note: "" }, ctx),
	);
}

/** The owner pauses or ends goal `goal` of `captain`, seen at `revision`. */
export async function settle(
	captain: WorkspaceId,
	goal: number,
	revision: number,
	to: "paused" | "ended",
): Promise<void> {
	await onCrew({ server: caseServer }, await owner(caseServer(), context), captain, (crew, ctx) =>
		withTicks(crew, "edit")!.settle({ goal, revision, to, note: "" }, ctx),
	);
}
