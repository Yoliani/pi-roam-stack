// The person's sessions and why each isn't simply finished, by what the server has at hand: nothing here starts a
// session's worker. All of it is read as that person (`asPerson`), so their pins, what they have read and their rights
// are their own and as they are now.

import {
	type Context,
	type Ctx,
	callerKeyOf,
	isChordError,
	type PersonId,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	RequestInbox,
	RolePlaces,
	SelectionList,
	type SelectionRow,
	type SessionId,
	sessionOf,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { People, type ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import type { MachineKeep } from "@earendil-works/pi-roam/v1/server/environments";
import { ReadAt, SessionPresence, type SessionSummary } from "@earendil-works/pi-roam/v1/sessions";
import { Keep } from "./contract.ts";
import { MANY, type Row, type Scope } from "./own.ts";
import { tidyPlugin } from "./plugin.ts";
import { inOrder, type Reason, reasonsIn } from "./reasons.ts";
import { AllSessions, CAPTAIN, Handed, PINNED } from "./selections.ts";
import { type Snooze, snoozeIn, snoozesOn } from "./snoozes.ts";
import type { Known } from "./store.ts";
import { runningTerminals } from "./terminals.ts";
import { commandsIn, timersOf } from "./timers.ts";

export type Root = Ctx<PiRoamPrincipal>;
export type Host = ServerRuntime["host"];

/** The most sessions read for one person: past it the ones longest at rest are what a list shows. */
const READ_MAX = 5_000;
const SCREEN = tidyPlugin.id("server");

/** Runs `act` as person `person`: what Pi lets them do at this moment, it does. */
export async function asPerson<T>(
	host: Host,
	person: PersonId,
	context: Context,
	act: (ctx: Root) => Promise<T>,
): Promise<T> {
	const known = await host.root(async (root) => (await root.get(People, {})).named({ person }, root), context);
	if (known === null) throw new Error("tidy: this person is no longer here");
	return host.root(act, context, { principal: { kind: "person", person, name: known.name } });
}

/** A session's row, with what its lists say of it. */
export type Seen = {
	readonly session: SessionId;
	readonly name: string;
	readonly place: WorkspaceId;
	readonly touchedAt: Row["touchedAt"];
	readonly answeredAt: number;
	readonly why: readonly Reason[];
	/** What the marks of the person it was read as say; no reason yet, as it is theirs alone (`judged`). */
	readonly snooze: Snooze | undefined;
};

type Told = Pick<SelectionRow<WorkspaceId>, "touchedAt" | "attention" | "summary" | "marks">;

function seenOf(session: WorkspaceId, name: string, place: WorkspaceId, told: Told): Seen {
	// Cast: a session's row has its kind's summary, or none yet.
	const summary = told.summary as SessionSummary | null;
	const readAt = told.marks[ReadAt.name];
	const answeredAt = summary?.answeredAt ?? 0;
	return {
		session: sessionOf(session),
		name,
		place,
		touchedAt: told.touchedAt,
		answeredAt,
		why: reasonsIn({
			attention: told.attention,
			run: summary?.run,
			busy: summary?.busy,
			answeredAt,
			readAt: typeof readAt === "number" ? readAt : undefined,
			pinned: told.marks[PINNED] === true,
			kept: told.marks[Keep.name] === true,
		}),
		snooze: snoozeIn(told.marks),
	};
}

/** Every row of `selection` below `workspace`, as `ctx`'s caller sees it. */
export async function rowsBelow(
	selection: string,
	workspace: WorkspaceId,
	ctx: Root,
): Promise<SelectionRow<WorkspaceId>[]> {
	const held = await ctx.get(SelectionList, { screen: SCREEN, selection, workspace });
	const watch = await held.list.watch(ctx);
	watch.start(async () => undefined);
	try {
		let now = watch.value;
		while (now.moreAfter && now.rows.length < READ_MAX) {
			const { length } = now.rows;
			await held.more(ctx);
			now = await until(held.list, ({ rows, moreAfter }) => rows.length > length || !moreAfter, ctx);
		}
		// Cast: both Selections read here are of workspaces, or read by their parent alone.
		return [...now.rows] as unknown as SelectionRow<WorkspaceId>[];
	} finally {
		await watch.stop();
	}
}

/** The places a person let in on some alone reaches: where they aren't present in Pi, its own list is refused. */
async function placesOf(ctx: Root): Promise<readonly WorkspaceId[]> {
	const params = { under: PI_WORKSPACE, kind: "", containers: true, makes: "", activity: false };
	try {
		const { list } = await ctx.get(RolePlaces, params);
		return (await until(list, () => true, ctx)).rows.map(({ workspace }) => workspace);
	} catch (error) {
		// Let in nowhere any more.
		if (isChordError(error, "forbidden")) return [];
		throw error;
	}
}

/** The sessions of `scope` as the person of `ctx` sees them, the one longest at rest first. */
export async function sessionsIn(scope: Scope, ctx: Root): Promise<Seen[]> {
	const below = async (place: WorkspaceId) => rowsBelow(AllSessions.name, place, ctx);
	const everywhere = async () => {
		try {
			return await below(PI_WORKSPACE);
		} catch (error) {
			if (!isChordError(error, "forbidden")) throw error;
			const each: SelectionRow<WorkspaceId>[] = [];
			for (const place of await placesOf(ctx)) each.push(...(await below(place)));
			return each;
		}
	};
	const rows = scope.kind === "place" ? await below(scope.place) : await everywhere();
	const wanted = scope.kind === "sessions" ? new Set<string>(scope.sessions) : undefined;
	const found = new Map<string, Seen>();
	for (const row of rows)
		if (wanted === undefined || wanted.has(row.row)) found.set(row.row, seenOf(row.row, row.name, row.parent, row));
	return [...found.values()].sort((a, b) => a.touchedAt - b.touchedAt);
}

/** Session `session` as the person of `ctx` sees it at this moment; `undefined`: archived, gone, or not theirs to see. */
export async function sessionNow(session: SessionId, ctx: Root): Promise<Seen | undefined> {
	// Cast: a session is a workspace, by the same id.
	const workspace = session as string as WorkspaceId;
	try {
		const { parent } = await until((await ctx.get(Workspace, { workspace })).info, () => true, ctx);
		if (parent === null) return undefined;
		const { children } = await ctx.get(Workspace, { workspace: parent });
		const watch = await children.watch(ctx);
		await watch.stop();
		const row = watch.value.rows.find((each) => each.workspace === workspace);
		return row?.presence.kind === "present" ? seenOf(workspace, row.name, parent, row.presence) : undefined;
	} catch (error) {
		if (isChordError(error, "forbidden")) return undefined;
		throw error;
	}
}

/** The sessions something in which waits for this person's answer. */
async function askingOf(ctx: Root): Promise<Set<string>> {
	const inbox = await ctx.get(RequestInbox, {});
	const asking = new Set<string>();
	let after: Parameters<typeof inbox.actionablePage>[0]["after"];
	do {
		const page = await inbox.actionablePage({ limit: 50, ...(after === undefined ? {} : { after }) }, ctx);
		for (const { conversation } of page.rows) if (conversation !== undefined) asking.add(conversation.session);
		after = page.next;
	} while (after !== undefined);
	return asking;
}

export type Judge = {
	readonly runtime: ServerRuntime;
	readonly machines: MachineKeep;
	/** What is remembered of a session from an earlier last look. */
	readonly known: (sessions: readonly Seen[], context: Context) => Promise<ReadonlyMap<string, Known>>;
};

/** `sessions` with every reason the server knows of, for the person of `ctx`. */
export async function judged(sessions: readonly Seen[], person: PersonId, judge: Judge, ctx: Root): Promise<Seen[]> {
	if (sessions.length === 0) return [];
	const asking = await askingOf(ctx);
	const callerKey = callerKeyOf({ kind: "person", person });
	return judge.runtime.host.root(async (root) => {
		const things = await root.get(Things, {});
		const mayArchive = async (place: WorkspaceId) =>
			(await things.answerOf({ workspace: place, thing: place, callerKey }, root))?.ticks.includes("move") === true;
		const found = await toldBy(sessions, judge, root);
		const snoozes = await snoozesOn(judge.runtime, root);
		const places = new Map<string, boolean>();
		const all: Seen[] = [];
		for (const each of found) {
			const { place, session } = each;
			if (!places.has(place)) places.set(place, await mayArchive(place));
			const more: Reason[] = [...each.why];
			if (places.get(place) !== true) more.push("denied");
			if (asking.has(session)) more.push("asks");
			if (snoozes === "known" && each.snooze !== undefined) more.push(each.snooze.kind);
			if (snoozes === "unknown") more.push("snoozeUnsure");
			all.push({ ...each, why: inOrder(more) });
		}
		return all;
	}, ctx);
}

/** What of a session's reasons is a person's alone. */
const PRIVATE: ReadonlySet<Reason> = new Set(["unseen", "pinned", "kept", "snoozed", "back", "snoozeUnsure"]);

/** `sessions` with the reasons that are nobody's secret; `root` is the server's. */
export const judgedForAgents = async (sessions: readonly Seen[], judge: Judge, root: Root): Promise<Seen[]> =>
	(await toldBy(sessions, judge, root)).map((each) => ({
		...each,
		why: inOrder(each.why.filter((reason) => !PRIVATE.has(reason))),
	}));

/** `sessions` with what the server knows of them whoever asks: `root` is its own. */
async function toldBy(sessions: readonly Seen[], { runtime, machines, known }: Judge, root: Root): Promise<Seen[]> {
	if (sessions.length === 0) return [];
	const ids = sessions.map(({ session }) => session);
	const { woken, silent } = await timersOf(ids, runtime, root);
	const commands = await commandsIn(ids, runtime, root);
	const remembered = await known(sessions, root);
	const handed = new Set((await rowsBelow(Handed.name, PI_WORKSPACE, root)).map(({ parent }) => parent as string));
	const running = [...(await runningTerminals(machines, true, root)).values()];
	const captains = new Map<string, boolean>();
	const all: Seen[] = [];
	for (const each of sessions) {
		const { session, place } = each;
		if (!captains.has(place)) captains.set(place, await isCaptains(place, root));
		const more: Reason[] = [...each.why];
		if (captains.get(place) === true) more.push("crew");
		if (woken.has(session)) more.push("wakes");
		if (handed.has(session)) more.push("handed");
		if (silent.length > 0 || commands.isSilent) more.push("unsure");
		if (commands.running.has(session)) more.push("working");
		if (await isOpened(session, root)) more.push("open");
		if (running.some((there) => there?.has(session) === true)) more.push("terminal");
		const before = remembered.get(session);
		// What was said since may have changed the rest.
		if (before !== undefined && before.touchedAt === each.touchedAt && before.answeredAt === each.answeredAt)
			more.push(...before.why);
		all.push({ ...each, why: inOrder(more) });
	}
	return all;
}

/** Whether `place` is a captain's, or stands in one. */
async function isCaptains(place: WorkspaceId, root: Root): Promise<boolean> {
	for (let at: WorkspaceId | null = place; at !== null; ) {
		const { kind, parent }: { kind: string; parent: WorkspaceId | null } = await until(
			(await root.get(Workspace, { workspace: at })).info,
			() => true,
			root,
		);
		if (kind === CAPTAIN) return true;
		at = parent;
	}
	return false;
}

/** Whether somebody has `session` open. */
async function isOpened(session: SessionId, root: Root): Promise<boolean> {
	const { count } = await root.get(SessionPresence, { session });
	return (await until(count, () => true, root)) > 0;
}

export const rowOf = ({ session, name, place, touchedAt, why, snooze }: Seen): Row => ({
	session,
	name,
	place,
	touchedAt,
	why: [...why],
	...(why.includes("snoozed") && snooze?.kind === "snoozed" && snooze.until !== undefined
		? { until: snooze.until }
		: {}),
});

/** `sessions` as a list shows them, cut at the most it may have. */
export const listed = (sessions: readonly Seen[]) => ({
	rows: sessions.slice(0, MANY).map(rowOf),
	more: sessions.length > MANY,
});
