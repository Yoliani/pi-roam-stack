// What a page test does in the test's process: a captain made to its end, and the acts of its agents (a proposal,
// progress, what they spent, a question), each signed in as that agent, on the case's server.
import { mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	BACKGROUND_CONTEXT as context,
	epochNow,
	Question,
	type RequestId,
	type SessionId,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { agentAsks, caseServer, ids, owner, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import {
	Captain,
	type CaptainInput,
	type CaptainSummary,
	type GoalTerms,
	type PostKind,
	type ProofLine,
} from "../contract.ts";
import { SessionOffer } from "../offer.ts";
import { CaptainStore } from "../store.ts";
import { onCrew } from "./pi.ts";

/** A project "Webshop" in `workspace`, on this device in `folder`, as its person makes one. */
export async function makeProject(workspace: WorkspaceId, name: string): Promise<WorkspaceId> {
	const { person } = await owner(caseServer(), context);
	const folder = ids.folder(await realpath(await mkdtemp(join(tmpdir(), "captains-project-"))));
	return caseServer().host.root(async (ctx) => {
		const by = { kind: "person", person } as const;
		const made = { workspace, name, input: { folder }, by };
		return (await makeWorkspace(await ctx.get(Things, {}), Project, made, ctx)).workspace;
	}, context);
}

/** The captain whose chat is `chat` offers a session, as its tool does. */
export async function offer(chat: SessionId, captain: WorkspaceId, project: string): Promise<RequestId> {
	const input = {
		captain,
		name: "Fix login",
		brief: "Fix the login.",
		project,
		wants: null,
		location: null,
		model: null,
	};
	return agentAsks(caseServer().host, chat, SessionOffer, { input, why: "" }, context);
}

/** A captain "Storefront" in `workspace`, and its chat. It has no purpose, so nothing is sent there. */
export async function makeCaptain(
	workspace: WorkspaceId,
	more: Partial<CaptainInput> = {},
): Promise<{ readonly captain: WorkspaceId; readonly chat: SessionId }> {
	const { person } = await owner(caseServer(), context);
	return caseServer().host.root(async (ctx) => {
		const by = { kind: "person", person } as const;
		const made = { workspace, name: "Storefront", input: { face: "drawn:3", ...more }, by };
		const { workspace: captain } = await makeWorkspace(await ctx.get(Things, {}), Captain, made, ctx);
		// Its documents and its chat come after its make, and are there once its row names the chat.
		const chatIn = (summary: unknown) => (summary as CaptainSummary | null)?.session ?? null;
		const place = await ctx.get(Workspace, { workspace: captain });
		const { summary } = await until(place.activity!, (now) => chatIn(now.summary) !== null, ctx);
		return { captain, chat: chatIn(summary)! };
	}, context);
}

/** Gives captain `captain` its line, as its owner does in its settings. */
export async function setAbout(captain: WorkspaceId, about: string): Promise<void> {
	await onCrew({ server: caseServer }, await owner(caseServer(), context), captain, async (crew, ctx) => {
		await withTicks(crew, "edit")!.setAbout({ about }, ctx);
	});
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

type Posted = {
	readonly kind: PostKind;
	readonly text?: string;
	readonly files?: readonly string[];
	readonly to?: readonly SessionId[];
};

/** Crew session `session` posts on the board, as its tool does in one repository. */
export async function posts(session: SessionId, said: readonly Posted[]): Promise<void> {
	for (const { kind, text = "", files = [], to = [] } of said)
		await asAgent(session, (crew, ctx) => {
			const claimed = files.map((path) => ({ shown: path, at: [{ key: "repo", path }] }));
			return crew.post({ kind, text, files: claimed, to: [...to], call: crypto.randomUUID() }, ctx);
		});
}

/** What crew session `session` got of the board so far; `apart`: a harness works in it. */
export async function gotBoard(session: SessionId, posts: number, characters: number, apart = false): Promise<void> {
	await asAgent(session, (crew, ctx) => crew.got({ read: null, posts, characters, apart }, ctx));
}

/** A person lets the crew of `captain` make `cap` posts a day; 0: none. */
export async function setBoard(captain: WorkspaceId, cap: number): Promise<void> {
	await onCrew({ server: caseServer }, await owner(caseServer(), context), captain, (crew, ctx) =>
		withTicks(crew, "edit")!.setBoard({ cap }, ctx),
	);
}

/** Session `session` was started by its captain as a verifier. */
export async function makeVerifier(captain: WorkspaceId, session: SessionId): Promise<void> {
	await caseServer().host.root(async (ctx) => {
		const store = await ctx.get(CaptainStore, {});
		const { crew } = (await store.of({ captain }, ctx))!;
		await store.addStarted({ session, crew, role: "verifier", startedAt: epochNow() }, ctx);
	}, context);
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

/** The names of the sessions right in place `workspace`. */
export async function sessionsAt(workspace: WorkspaceId): Promise<string[]> {
	return caseServer().host.root(async (ctx) => {
		const { rows } = await until((await ctx.get(Workspace, { workspace })).children, () => true, ctx);
		return rows.map(({ name }) => name);
	}, context);
}

/** Captain `captain` follows session `session` by its person's word, as stored once they pressed for it. */
export async function followed(captain: WorkspaceId, session: SessionId): Promise<void> {
	const { person } = await owner(caseServer(), context);
	await caseServer().host.root(async (ctx) => {
		const store = await ctx.get(CaptainStore, {});
		const { crew } = (await store.of({ captain }, ctx))!;
		const at = epochNow();
		await store.follow({ session, crew, captain, person, at, answeredAt: at, endedAt: at }, ctx);
	}, context);
}

type Page = {
	readText(args: object, ctx: unknown): Promise<{ markdown: string }>;
	writeText(args: { markdown: string }, ctx: unknown): Promise<unknown>;
};

/** `act` on the Crew rules of captain `captain`. */
const onCrewRules = <T>(captain: WorkspaceId, act: (page: Page, ctx: unknown) => Promise<T>) =>
	caseServer().host.root(async (ctx) => {
		const { files } = (await (await ctx.get(CaptainStore, {})).of({ captain }, ctx))!;
		const at = { workspace: captain, thing: files!.crewRules };
		return act((await ctx.get(DocumentKind.contract, at)) as Page, ctx);
	}, context);

/** The Crew rules of captain `captain` as they are now. */
export async function crewRules(captain: WorkspaceId): Promise<string> {
	return onCrewRules(captain, async (page, ctx) => (await page.readText({}, ctx)).markdown);
}

/** Captain `captain` has `rule` in its Crew rules, as it writes one it learned. */
export async function learned(captain: WorkspaceId, rule: string): Promise<void> {
	await onCrewRules(captain, async (page, ctx) => {
		const { markdown } = await page.readText({}, ctx);
		await page.writeText({ markdown: `${markdown}- ${rule}\n` }, ctx);
	});
}

/** Keeps what `line` says of a crew session's checks, as its report does. */
export async function keepChecks(captain: WorkspaceId, line: ProofLine): Promise<void> {
	await caseServer().host.root(async (ctx) => {
		const store = await ctx.get(CaptainStore, {});
		await store.keepProof({ crew: (await store.of({ captain }, ctx))!.crew, line }, ctx);
	}, context);
}
