// The sessions in a captain's place, read as the server: its chat and its crew. The place is the one record of who is
// in a crew, so a session a person makes there or moves there joins it, and one moved out or archived leaves it.

import {
	type Ctx,
	type PiRoamPrincipal,
	type SessionId,
	sessionOf,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { Member } from "./contract.ts";

/** The sessions right in place `captain`, the newest activity first; `ctx` is the server's. */
export async function sessionsIn(captain: WorkspaceId, ctx: Ctx<PiRoamPrincipal>): Promise<Member[]> {
	const place = await ctx.get(Workspace, { workspace: captain });
	// Sent only while followed: one look, then let go.
	const watch = await place.children.watch(ctx);
	await watch.stop();
	const members: Member[] = [];
	for (const { kind, workspace, name, presence } of watch.value.rows) {
		if (kind !== SessionWorkspace.name || presence.kind !== "present") continue;
		const { attention, touchedAt } = presence;
		const state = attention === "failed" || attention === "working" ? attention : "idle";
		members.push({ session: sessionOf(workspace), name, state, lastActiveAt: touchedAt });
	}
	return members.sort((a, b) => b.lastActiveAt - a.lastActiveAt);
}

/** Session `session` among `members`, unless it is the captain's own chat `chat`. */
export function crewMember(members: readonly Member[], chat: SessionId, session: SessionId): Member | undefined {
	return session === chat ? undefined : members.find((member) => member.session === session);
}
