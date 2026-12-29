import { existsSync } from "node:fs";
import { cp, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, afterEach, before, beforeEach } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type FolderPath,
	idOf,
	type PiRoamPrincipal,
	Request,
	type RequestId,
	RequestInbox,
	type SessionId,
	sessionOf,
	type ThingId,
	ThingsList,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { type ProviderId, type ProviderRows, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { makeWorkspace, OneThing, Things, thingIdFor } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView, EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { HarnessProvider, HarnessProviderV3, STEP_TOOL } from "../engine/contract.ts";
import { ChatPermission } from "../engine/permissions.ts";
import { keyIn } from "../engine/rows.ts";
import { commandVariable, HARNESS_IDS, type HarnessId, listVariable } from "../harnesses.ts";
import type { Level } from "../levels.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const FAKE = fileURLToPath(new URL("fake-harness.mjs", import.meta.url));

const LIST = fileURLToPath(new URL("fake-list.mjs", import.meta.url));

/** Pi Roam's own plugins, copied out: a build refuses the contracts of a Pi Roam in the plugin's own folder. */
export let builtIn: string;
/** This plugin, copied: a test edits the copy and applies it. */
export let plugin: string;
before(async () => {
	builtIn = join(await realpath(await mkdtemp(join(tmpdir(), "harness-engine-pi-"))), "plugins");
	plugin = join(builtIn, "../pi-roam-harnesses");
	const skip = new Set(["node_modules", "test"]);
	await cp(ROOT, plugin, { recursive: true, filter: (from) => !skip.has(basename(from)) });
	const own = new URL("../plugins", import.meta.resolve("@earendil-works/pi-roam/tsconfig.plugin.json"));
	await cp(fileURLToPath(own), builtIn, { recursive: true });
});
after(() => rm(join(builtIn, ".."), { recursive: true, force: true }));

export let t: TestServer;
export let folder: FolderPath;
export let owner: PagePerson;
export let home: WorkspaceId;
export let engines: ProviderId;
export let root: WorkspaceId;

beforeEach(async () => {
	folder = ids.folder(await realpath(await mkdtemp(join(tmpdir(), "harness-engine-"))));
	for (const id of HARNESS_IDS) process.env[commandVariable(id)] = `${FAKE} ${id}`;
	process.env.FAKE_ACP_LOG = join(folder, "log");
	t = await testServer({ builtIn, plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	await asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		const by = { kind: "person", person: owner.person } as const;
		const pi = await things.pi({}, ctx);
		const input = { folder };
		home = (await makeWorkspace(things, Project, { workspace: pi, name: "Home", input, by }, ctx)).workspace;
		engines = thingIdFor(pi, HarnessProvider, keyIn(pi));
		root = pi;
	});
	// The harnesses are offered once this Pi has another model.
	await testModelProvider(t, { workspace: root, by: owner, name: "Pi's own" }, context);
	for (const place of [root, home]) await eventually(async () => (await offered(place)).some(isEngines));
	// What most tests are about: harnesses that ask. By itself a new chat asks nothing (`permissions.test.ts`).
	if (existsSync(join(plugin, "levels.ts"))) for (const id of HARNESS_IDS) await startsAt(id, "ask");
});
afterEach(async () => {
	await t?.close(context);
	const lists = ["FAKE_LISTS", ...HARNESS_IDS.map(listVariable)];
	for (const name of ["FAKE_ACP_LOG", ...lists, ...HARNESS_IDS.map(commandVariable)]) delete process.env[name];
	await rm(folder, { recursive: true, force: true });
});

/** From now on each harness lists models, by the stand-in; files in `folder` say how (`fake-list.mjs`). */
export function listing(): void {
	process.env.FAKE_LISTS = folder;
	for (const id of HARNESS_IDS) process.env[listVariable(id)] = `'${process.execPath}' '${LIST}' ${id}`;
}

/** Reads the lists again, as Refresh models does. */
export const refresh = () =>
	as(owner, async (ctx) => {
		const held = await ctx.get(HarnessProvider.contract, { workspace: root, thing: engines as never });
		await withTicks(held, "manage")!.refreshModels({}, ctx);
	});

export const file = (name: string) => join(folder, name);
export const script = (steps: unknown[]) => `script:${JSON.stringify(steps)}`;

/** The main agent's script that starts a subagent for each of `agents` at once. */
export const spawning = (
	agents: { name: string; harness: string; task: string; tools?: string[]; context?: "fork" }[],
) =>
	callAnswer("codemode", {
		code: `return await Promise.all(${JSON.stringify(agents)}.map(({ name, harness, task, ...more }) =>
			tools.pi__subagents__tools__spawn({ name, task, ...more.tools && { tools: more.tools },
				...more.context && { context: more.context },
				model: { provider: ${JSON.stringify(engines)}, model: harness, thinking: "off" } })));`,
	});
export const code = (text: string) => callAnswer("codemode", { code: text });

/** Waits until a harness ended one more turn of its own: Pi's stays open while subagents of the harness work on. */
export async function nextEnd(): Promise<() => Promise<void>> {
	const count = async () => (await log()).filter((one) => "ended" in one).length;
	const before = await count();
	return () => eventually(async () => (await count()) > before);
}

export function tool(title: string, hold: string) {
	return { title, input: { command: title }, output: "ok", hold: file(hold) };
}

export async function log(): Promise<
	{
		pid: number;
		cwd: string;
		method: string;
		mode: string;
		rules: boolean;
		flag?: boolean;
		text?: string;
		set?: string;
		pictures?: string[];
	}[]
> {
	const text = await readFile(file("log"), "utf8").catch(() => "");
	return text
		.split("\n")
		.filter(Boolean)
		.map((line) => JSON.parse(line));
}

export async function eventually(done: () => Promise<boolean>): Promise<void> {
	while (!(await done())) await new Promise((resolve) => setTimeout(resolve, 50));
}

export const alive = (pid: number) => {
	try {
		return process.kill(pid, 0);
	} catch {
		return false;
	}
};

/** Waits until the harnesses got `count` prompts. */
export const prompted = (count: number) =>
	eventually(async () => (await log()).filter(({ method }) => method === "session/prompt").length === count);

/** The failed answers of a conversation, in words. */
export const errorsOf = (view: ConversationView) =>
	view.entries.flatMap(({ model }) => {
		const message = model?.[0];
		return message?.role === "assistant" && message.stopReason === "error" ? [message.errorMessage] : [];
	});

/** Long enough for a second report to come, if there were one. */
export const quiet = () => new Promise((resolve) => setTimeout(resolve, 1_500));

export async function sessionOn(answers: string[]): Promise<SessionId> {
	const provider = await testModelProvider(t, { workspace: home, by: owner, script: answers }, context);
	return makeSession({ provider, model: ids.model("faux-1"), thinking: "off" });
}

export function makeSession(
	model: { provider: ProviderId; model: ReturnType<typeof ids.model>; thinking: "off" },
	more: { readonly shared?: boolean } = {},
) {
	return asServer(async (ctx) => {
		const by = { kind: "person", person: owner.person } as const;
		const made = { workspace: home, name: "Work", input: { model, ...more }, by };
		return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace);
	});
}

export function send(session: SessionId, text: string): Promise<unknown> {
	return as(owner, async (ctx) =>
		withTicks(await mainOf(session, ctx), "send")!.submit(
			{ parts: [text], whenBusy: "followUp", requestId: uuidv7() },
			ctx,
		),
	);
}

export const answers = (view: ConversationView | null) =>
	view?.entries.filter(({ kind }) => kind === "pi.assistant").map(textOf) ?? [];

/** Waits until the main conversation's agent said `text`. */
export function said(session: SessionId, text: string): Promise<unknown> {
	return as(owner, async (ctx) => {
		const read = withTicks(await mainOf(session, ctx), "read")!;
		return until(read.view, (view) => answers(view as ConversationView | null).includes(text), within(text, ctx));
	});
}

/** What the subagents reported to the main conversation, in order. */
export async function reports(session: SessionId): Promise<string[]> {
	const view = await viewOf(session);
	return view.entries.flatMap((entry) => {
		const { author } = (entry.data ?? {}) as { author?: { kind: string; name: string; outcome: string } };
		return author?.kind === "subagent" ? [`${author.name} ${author.outcome}: ${textOf(entry)}`] : [];
	});
}

export function viewOf(session: SessionId, conversation?: ConversationKey): Promise<ConversationView> {
	return as(owner, async (ctx) => {
		const read = withTicks(await mainOf(session, ctx, conversation), "read")!;
		return (await until(read.view, (view) => view !== null, within("the conversation", ctx))) as ConversationView;
	});
}

/** The thoughts in a conversation, also of an answer under way. */
export const thoughtsOf = (view: ConversationView): string => {
	const live = view as { docs?: unknown; documents?: unknown } as Record<string, unknown>;
	return JSON.stringify([view.entries.map(({ model }) => model), live]);
};

/** The request a person is asked, as they read it. */
export const questionOf = (request: RequestId) =>
	as(owner, async (ctx) => (await (await ctx.get(Request, { request })).read!({}, ctx)).input) as Promise<{
		title: string;
		detail: string;
		options: { id: string; allows: boolean }[];
	}>;

export const answer = (request: RequestId, option: string) =>
	as(owner, async (ctx) => (await ctx.get(Request, { request })).answer!({ answer: { option } }, ctx));

/** From now on new chats with `harness` start at `level`. */
export const startsAt = (harness: HarnessId, level: Level) =>
	settingsAs(owner, (held, ctx) => held.levels!.setLevel({ harness, level }, ctx));

/** The provider's settings as `who` holds them. */
export const settingsAs = <T>(
	who: PagePerson,
	fn: (
		held: { rules?: RulesOf | undefined; levels?: LevelsOf | undefined; leading?: LeadingOf | undefined },
		ctx: Ctx<PiRoamPrincipal>,
	) => Promise<T>,
) =>
	as(who, async (ctx) => {
		// The tests of an update start with a 0.8.0.
		const isNow = existsSync(join(plugin, "engine/lead.ts"));
		const contract = (isNow ? HarnessProvider : HarnessProviderV3).contract as typeof HarnessProvider.contract;
		const held = await ctx.get(contract, { workspace: root, thing: engines as never });
		const [rules, levels, leading] = [
			withTicks(held, "rules"),
			withTicks(held, "levels"),
			isNow ? withTicks(held, "leading") : undefined,
		];
		return fn(
			{
				rules: rules as RulesOf | undefined,
				levels: levels as LevelsOf | undefined,
				leading: leading as LeadingOf | undefined,
			},
			ctx,
		);
	});
type LeadingOf = { setLeads(args: { leads: boolean }, ctx: Ctx<PiRoamPrincipal>): Promise<unknown> };
type LevelsOf = {
	setLevel(args: { harness: HarnessId; level: Level }, ctx: Ctx<PiRoamPrincipal>): Promise<unknown>;
};
type RulesOf = {
	setAsks(args: { harness: string; asks: boolean }, ctx: Ctx<PiRoamPrincipal>): Promise<unknown>;
	setAtOnce(args: { atOnce: number }, ctx: Ctx<PiRoamPrincipal>): Promise<unknown>;
};

/** The harness's calls in a conversation: title, output, failed. */
export function stepsOf(view: ConversationView): [string, string, boolean][] {
	const titles = new Map<string, string>();
	const steps: [string, string, boolean][] = [];
	for (const { model } of view.entries) {
		const message = model?.[0];
		if (message?.role === "assistant")
			for (const part of message.content)
				if (part.type === "toolCall" && part.name === STEP_TOOL) titles.set(part.id, String(part.arguments.title));
		if (message?.role === "toolResult")
			steps.push([titles.get(message.toolCallId) ?? "?", wordsOf(message.content), message.isError]);
	}
	return steps;
}

export async function agentOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent's row", ctx))).rows;
	return ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
}

export async function mainOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>, conversation?: ConversationKey) {
	const agent = await agentOf(session, ctx);
	const main = (await until(agent.main, (key) => key !== null, within("the main conversation", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation: conversation ?? main });
}

/** The chat goes on with another model, chosen by its owner. */
export const goOnWith = (session: SessionId, model: string) =>
	as(owner, async (ctx) => {
		const held = await agentOf(session, ctx);
		const conversation = (await until(held.main, (key) => key !== null, within("the main conversation", ctx)))!;
		const choice = { provider: engines, model: ids.model(model), thinking: "off" as const };
		await withTicks(held, "configure")!.setModel({ conversation, model: choice }, ctx);
	});

/** What the chat itself may do from now on, chosen by its owner. */
export const levelTo = (session: SessionId, level: Level) =>
	as(owner, async (ctx) => {
		const conversation = (await until((await agentOf(session, ctx)).main, (key) => key !== null, ctx))!;
		const held = await ctx.get(ChatPermission, { session, conversation, provider: engines as never });
		await withTicks(held, "configure")!.set({ level }, ctx);
	});

/** Stops the chat's own turn. */
export const stopMain = (session: SessionId) =>
	as(owner, async (ctx) => withTicks(await mainOf(session, ctx), "stop")!.abort(ctx));

export function subagent(session: SessionId, name: string): Promise<ConversationKey> {
	return as(owner, async (ctx) => {
		const { settings } = await agentOf(session, ctx);
		const { rows } = await until(settings!, (now) => now.rows.some((row) => row.name === name), within(name, ctx));
		return rows.find((row) => row.name === name)!.conversation;
	});
}

export function asked() {
	return as(owner, async (ctx) => {
		const inbox = await ctx.get(RequestInbox, {});
		for (;;) {
			const [row] = (await inbox.actionablePage({ limit: 10 }, ctx)).rows;
			if (row !== undefined) return row.request;
			await new Promise((resolve) => setTimeout(resolve, 50));
		}
	});
}

export const wordsOf = (content: readonly { type: string; text?: string }[] | string) =>
	typeof content === "string" ? content : content.map(({ text }) => text ?? "").join("");

/** An entry's words, without Pi's block about who sent it. */
export function textOf(entry: EntryRecord): string {
	const message = entry.model?.[0];
	if (message === undefined || message.role === "system") return "";
	const { content } = message;
	return typeof content === "string"
		? content
		: wordsOf(content.filter((part) => part.type === "text" && !part.text.startsWith("<sender")) as never);
}

export function asServer<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return t.host.root(fn, context);
}

export async function as<T>(who: PagePerson, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return (await t.client(who, context)).root(fn, context);
}

/** Stops the whole Pi with its workers, and starts it again on the same data. */
export async function restart(): Promise<void> {
	t = await t.restart(context);
	await eventually(async () => (await offered(home)).some(isEngines));
}

/** The models a new session at `workspace` may have, as Pi's own start screen reads them. */
export const offered = (workspace: WorkspaceId) =>
	asServer(async (ctx) => {
		const models = await ctx.get(SessionModels, { workspace, agents: "new" });
		await until(models.complete, (isComplete) => isComplete, ctx);
		return models.list!({}, ctx);
	});

/** Whether `row` is the harnesses', once they are offered. */
const isEngines = ({ provider, models }: ProviderRows) => provider === engines && models.length > 0;

/** Archives `session`, as its owner does. */
export const archive = (session: SessionId) =>
	as(owner, async (ctx) =>
		(await ctx.get(Workspace, { workspace: home })).archiveWorkspace!({ workspace: session, archived: true }, ctx),
	);

export const thisDevice = () =>
	asServer(async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as ThingId);

/** Takes `machine` from the agents of every session in `home`. */
export const noWork = (machine: ThingId) =>
	as(owner, async (ctx) =>
		(await ctx.get(Workspace, { workspace: home })).hideThing!({ thing: machine, shown: false }, ctx),
	);
