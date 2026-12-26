// What a key does to sessions: reads one, starts one, sends to it, stops it, and tells what became of a message. Reads
// and makes run as the key's maker. Sending and stopping go through the sessions plugin's `SessionControl`, which takes
// the server only, so that person's right to them is asked right before, and a message carries the key it came with.

import {
	BACKGROUND_CONTEXT,
	type Context,
	type Ctx,
	isChordError,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	sessionOf,
	until,
	Workspace,
	type WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { callerKey, type ServerRuntime, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import {
	AgentConversation,
	AgentKind,
	type AgentThingId,
	SessionControl,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import type { ConversationView, EntryRecord, LiveState } from "@earendil-works/pi-roam/v1/web";
import type { StartBody } from "./bodies.ts";
import type { Visitor } from "./guard.ts";
import { isOver, type Line, lineOf, messageOf, type Outcome, outcomeOf } from "./outcome.ts";
import { Sent } from "./own.ts";
import { sessionAt } from "./places.ts";
import { Refusal } from "./refusal.ts";

type Root = Ctx<PiRoamPrincipal>;
type Host = ServerRuntime["host"];

/** Runs `act` as `visitor`'s person: what Pi lets them do now, it does. */
export const asPerson = <T>(host: Host, { person }: Visitor, context: Context, act: (ctx: Root) => Promise<T>) =>
	host.root(act, context, { principal: person });

/** What the person may do with session `session`'s agents now, and the thing that says so. */
async function accessOf({ person }: Visitor, session: SessionId, ctx: Root) {
	const { answer } = await ctx.get(SessionAccess, { session, callerKey: callerKey(person) });
	const now = await until(answer, (value) => value !== undefined, ctx);
	// Cast: the answer's thing is the session's agent thing, `SessionAccess`' own words.
	return now === null ? undefined : { agent: now.agentThing as AgentThingId, ticks: now.ticks };
}

/** The session's agent thing, held as the person; refused for one who may not read there. */
async function agentOf(visitor: Visitor, session: SessionId, ctx: Root) {
	const access = await accessOf(visitor, session, ctx);
	if (access?.ticks.includes("read") !== true) throw new Refusal("not_found", "No such session.");
	return ctx.get(AgentKind.contract, { workspace: session, thing: access.agent });
}

/** The session's main conversation, held as the person: what they may read of it. */
async function feedOf(visitor: Visitor, session: SessionId, ctx: Root) {
	const agent = await agentOf(visitor, session, ctx);
	const main = await until(agent.main, (key) => key !== null, ctx);
	const feed = withTicks(await ctx.get(AgentConversation, { session, conversation: main! }), "read");
	if (feed === undefined) throw new Refusal("not_found", "No such session.");
	return feed;
}

/** How session `session` stands, without starting its worker. */
export async function standOf(visitor: Visitor, session: SessionId, ctx: Root) {
	const agent = await agentOf(visitor, session, ctx);
	const main = await until(agent.main, (key) => key !== null, ctx);
	const watch = await agent.conversations.watch(ctx);
	await watch.stop();
	const now = watch.value.rows.find(({ conversation }) => conversation === main);
	const run = now?.run ?? { kind: "idle" as const };
	return {
		state: run.kind === "busy" ? "working" : run.kind,
		...(run.kind === "failed" ? { reason: run.reason } : {}),
		model: now?.model ?? agent.model.value,
		location: now?.location ?? agent.location.value,
		activeAt: now?.lastActivityAt ?? 0,
	};
}

/** A page of the transcript, oldest first: of the `limit` entries right before entry `before`, those that say something. */
export async function transcriptOf(
	visitor: Visitor,
	session: SessionId,
	{ limit, before }: { readonly limit: number; readonly before: number | undefined },
	ctx: Root,
): Promise<{ readonly messages: Line[]; readonly before: number | null }> {
	const feed = await feedOf(visitor, session, ctx);
	if (before !== undefined && before <= 1) return { messages: [], before: null };
	const page = await feed.entries(
		// Cast: an entry's id is its number.
		{ limit, order: "descending", ...(before === undefined ? {} : { maxEntry: (before - 1) as EntryRecord["id"] }) },
		ctx,
	);
	const items = page.items as EntryRecord[];
	return {
		messages: items.flatMap((entry) => lineOf(entry, visitor.key.projects !== null) ?? []),
		before: page.more && items[0] !== undefined ? Number(items[0].id) : null,
	};
}

/** How far back a message is looked for, in pages of `PAGE` entries. */
const PAGES_MAX = 20;
const PAGE = 100;

/** What became of message `message`, once it is over or `waited` ends the wait. */
export async function outcomeAt(
	visitor: Visitor,
	session: SessionId,
	message: string,
	waited: AbortSignal,
	ctx: Root,
): Promise<Outcome> {
	const feed = await feedOf(visitor, session, ctx);
	/** The entries since the message, once it is placed. A view holds only the newest, so they are gathered here. */
	let since: EntryRecord[] | undefined;
	const read = async (view: ConversationView): Promise<Outcome | undefined> => {
		const [oldest] = view.entries;
		const last = since?.at(-1)?.id;
		if (since !== undefined && last !== undefined && (view.before ?? 0) <= last)
			since.push(...view.entries.filter(({ id }) => id > last));
		else {
			const at = view.entries.findIndex((entry) => messageOf(entry) === message);
			if (at >= 0) since = view.entries.slice(at + 1);
			else if (isQueued(view, message)) return { state: "queued" };
			else {
				const older = await sinceMessage(feed, message, oldest?.id, ctx);
				if (older === undefined) return undefined;
				since = [...older, ...view.entries];
			}
		}
		return outcomeOf(since, view.docs["pi.live"] as LiveState | undefined);
	};
	const context = withAbortSignal(waited, ctx);
	for (let seen: unknown = null; ; ) {
		seen = await until(feed.view, (value) => value !== null && value !== seen, seen === null ? ctx : context).catch(
			(error: unknown) => {
				// The wait's own end is no failure: how the message stands then is the answer.
				if (!waited.aborted || ctx.abortSignal?.aborted === true) throw error;
				return feed.view.value;
			},
		);
		// Cast: the feed sends Durable's view as `unknown`; not `null`, as it once arrived.
		const now = await read(seen as ConversationView);
		if (now === undefined) throw new Refusal("not_found", "No such message in this session.");
		if (isOver(now) || waited.aborted) return now;
	}
}

/** Whether message `message` waits in the conversation's queue. */
function isQueued(view: ConversationView, message: string): boolean {
	const queue = view.docs["pi.inbox"] as { readonly items?: readonly { readonly entry?: unknown }[] } | undefined;
	return queue?.items?.some(({ entry }) => isMessage(entry, message)) === true;
}

const isMessage = (entry: unknown, message: string): boolean =>
	typeof entry === "object" && entry !== null && messageOf(entry as EntryRecord) === message;

/** The entries after message `message`, read back from entry `from`; `undefined` where it isn't found. */
async function sinceMessage(
	feed: Awaited<ReturnType<typeof feedOf>>,
	message: string,
	from: EntryRecord["id"] | undefined,
	ctx: Root,
): Promise<readonly EntryRecord[] | undefined> {
	let since: EntryRecord[] = [];
	let next = from;
	for (let page = 0; page < PAGES_MAX && next !== undefined && next > 1; page++) {
		const maxEntry = (next - 1) as EntryRecord["id"];
		const { items, more } = await feed.entries({ limit: PAGE, order: "descending", maxEntry }, ctx);
		const entries = items as EntryRecord[];
		since = [...entries, ...since];
		const at = since.findIndex((entry) => messageOf(entry) === message);
		if (at >= 0) return since.slice(at + 1);
		next = more ? entries[0]?.id : undefined;
	}
	return undefined;
}

/** How long making a session or placing a message may take, in ms, whoever still waits for it. */
const ACT_MAX = 120_000;

/**
 * Runs `act` as the person to its end, also when the caller hangs up: a script that lost its connection asks again
 * with the same id and finds what it made.
 */
export const toItsEnd = <T>(host: Host, visitor: Visitor, act: (ctx: Root) => Promise<T>): Promise<T> =>
	asPerson(host, visitor, withAbortSignal(AbortSignal.timeout(ACT_MAX), BACKGROUND_CONTEXT), act);

/** Makes a session in `project` as the person, as their page's New session does; its id. */
export async function make(
	project: WorkspaceId,
	{ name, model, location }: StartBody,
	ctx: Root,
): Promise<SessionId | "refused"> {
	const place = withTicks(await ctx.get(Workspace, { workspace: project }), "make");
	if (place === undefined) return "refused";
	const at =
		location === undefined
			? undefined
			: location.folder === undefined
				? { kind: "scratch", machine: location.machine }
				: { kind: "folder", location: { machine: location.machine, folder: location.folder } };
	const input = {
		...(model === undefined ? {} : { model: { ...model, thinking: model.thinking ?? "medium" } }),
		...(at === undefined ? {} : { location: at }),
		// Its first message names it.
		...(name === undefined ? { nameFromFirstMessage: true } : {}),
	};
	const made = await place.makeWorkspace({ kind: SessionWorkspace.name, name: name ?? "New session", input }, ctx);
	return sessionOf(made.workspace);
}

/** Whether `error` says for sure that nothing was made. */
export const madeNothing = (error: unknown): boolean =>
	isChordError(error, "invalid") || isChordError(error, "forbidden");

/** Puts `text` in front of the session's main agent as the person's message; placed once for one `message`. */
export async function send(
	host: Host,
	visitor: Visitor,
	session: SessionId,
	{
		message,
		text,
		whenBusy,
	}: { readonly message: string; readonly text: string; readonly whenBusy?: "steer" | "queue" },
	ctx: Root,
): Promise<void> {
	const { person, name } = visitor.person;
	const key = visitor.key.name;
	const input = {
		text,
		// The name is what the agent reads of its sender: it is told that nobody typed this.
		author: { kind: "person", person, name: `${name}, through a script with the API key ${JSON.stringify(key)}` },
		entry: { kind: Sent.kind, data: { message, key, person: name, text } },
		requestId: message,
		whenBusy: whenBusy === "steer" ? "steer" : "followUp",
	} as const;
	await controlled(host, visitor, session, "send", ctx, (control, root) => control.send(input, root));
}

/** Stops what the session's main agent does now; whether something ran. */
export async function stop(host: Host, visitor: Visitor, session: SessionId, ctx: Root): Promise<boolean> {
	return (await controlled(host, visitor, session, "stop", ctx, (control, root) => control.stop({}, root))).stopped;
}

/**
 * Runs `act` on the session as the server. Reaching it may start its worker, which takes seconds: only then is it asked,
 * right before the act, whether the session is still the key's and its person may do this there. `ctx` is that person's.
 */
const controlled = <T>(
	host: Host,
	visitor: Visitor,
	session: SessionId,
	tick: "send" | "stop",
	ctx: Root,
	act: (control: Reference<typeof SessionControl>, root: Root) => Promise<T>,
): Promise<T> =>
	host.root(async (root) => {
		const control = await root.get(SessionControl, { session });
		await sessionAt(visitor.key, session, ctx);
		if ((await accessOf(visitor, session, ctx))?.ticks.includes(tick) !== true)
			throw new Refusal("not_allowed", "The person who made this key may not do this in that session.");
		return act(control, root);
	}, ctx);
