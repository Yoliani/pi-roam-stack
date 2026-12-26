// The sessions in a captain's place, read as the server: its chat and its crew. The place is the one record of who is
// in a crew, so a session a person makes there or moves there joins it, and one moved out or archived leaves it.

import {
	type Ctx,
	epochNow,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { type SessionSummary, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { Member } from "./contract.ts";
import { type CaptainRow, CaptainStore } from "./store.ts";

/**
 * How long a session just started counts as at work without a sign of its first run, in ms: longer than its brief may
 * take to reach it (`onSession`'s tries). Then it never began, whatever the reason, and holds no place.
 */
const STARTING = 120_000;

/** A session in a captain's place; `ran`: it has worked, or works. */
type Placed = Member & { readonly ran: boolean };

/** Captain `captain`'s name now: people rename its place, and the row keeps the one it was made with. */
export async function nameOf(captain: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<string> {
	return (await until((await ctx.get(Workspace, { workspace: captain })).info, () => true, ctx)).name;
}

/** What sessions `sessions` do now, wherever they are; one archived or gone is left out. `ctx` is the server's. */
export async function statesOf(sessions: readonly SessionId[], ctx: Ctx<PiRoamPrincipal>): Promise<Member[]> {
	const facts = await (await ctx.get(Things, {})).factsOf({ rows: [...sessions] }, ctx);
	return Promise.all(
		facts.map(async ({ row, attention, touchedAt }) => {
			const session = sessionOf(row as WorkspaceId);
			const state = attention === "failed" || attention === "working" ? attention : "idle";
			return { session, name: await nameOf(session, ctx), state, lastActiveAt: touchedAt };
		}),
	);
}

/** The sessions right in place `captain`, the newest activity first; `ctx` is the server's. */
export async function sessionsIn(captain: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<Placed[]> {
	const place = await ctx.get(Workspace, { workspace: captain });
	// Sent only while followed: one look, then let go.
	const watch = await place.children.watch(ctx);
	await watch.stop();
	const members: Placed[] = [];
	for (const { kind, workspace, name, presence } of watch.value.rows) {
		if (kind !== SessionWorkspace.name || presence.kind !== "present") continue;
		const { attention, touchedAt } = presence;
		// Cast: Pi checks a session's summary against its kind's.
		const summary = presence.summary as SessionSummary | null;
		const ran = summary !== null && (summary.run !== "idle" || summary.answeredAt > 0);
		const state = attention === "failed" || attention === "working" ? attention : "idle";
		members.push({ session: sessionOf(workspace), name, state, lastActiveAt: touchedAt, ran });
	}
	return members.sort((a, b) => b.lastActiveAt - a.lastActiveAt);
}

/**
 * The crew of `captain`: the sessions in its place but its own chat, the newest activity first. One it just started is
 * `working` before it says so itself, so the crew limit counts it at once.
 */
export async function crewOf(
	{ captain, crew, session: chat }: CaptainRow,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Member[]> {
	const placed = (await sessionsIn(captain, ctx)).filter(({ session }) => session !== chat);
	const store = await ctx.get(CaptainStore, {});
	const rows = await store.startedOf({ sessions: placed.map(({ session }) => session) }, ctx);
	return placed.map(({ ran, ...member }) => {
		// One started by another captain and moved here is as one a person moved here.
		const row = rows.find((each) => each.session === member.session && each.crew === crew);
		if (row === undefined) return member;
		const starting = !ran && epochNow() - row.startedAt < STARTING;
		return {
			...member,
			...(starting ? { state: "working" as const } : {}),
			...(row.role === "" ? {} : { role: row.role }),
		};
	});
}
