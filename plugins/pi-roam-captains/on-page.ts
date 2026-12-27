// A captain on the page: its place's hold, split into its own chat and its crew.

import type { ChildRow, SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { markOf, type RowStatus, type SessionStatus } from "@earendil-works/pi-roam/v1/web/sessions";
import { useMemo } from "react";
import type { CaptainSummary } from "./contract.ts";
import { faceUrl, shownFace } from "./faces.ts";

/** A session's row the reader is present in. */
export type SessionRow = ChildRow & { readonly presence: Extract<ChildRow["presence"], { readonly kind: "present" }> };

/** A captain as the page shows it. */
export type CaptainNow = {
	readonly name: string;
	readonly about: string;
	/** Its face as an image's address. */
	readonly face: string;
	/** The same face as it is stored, for the faces to choose from. */
	readonly chosen: string;
	/** The goal it proposes, by its words; `""`: none. */
	readonly proposal: string;
	/** Its chat's id; `null` until it is made. */
	readonly session: SessionId | null;
	/** Its chat's row; `undefined` while there is none (archived or deleted). */
	readonly chat: SessionRow | undefined;
	/** Its crew, the newest activity first. */
	readonly crew: readonly SessionRow[];
};

const READ = ["info", "children", "activity"] as const;

/** Captain `captain` now; `undefined` until it is read. */
export function useCaptain(captain: WorkspaceId): CaptainNow | undefined {
	const hold = useWorkspace(captain, READ);
	const data = hold.kind === "ready" ? hold.held.data : undefined;
	const name = data?.info.name;
	const children = data?.children;
	// Cast: Pi checks a captain's summary against its kind's.
	const summary = data?.activity.summary as CaptainSummary | null | undefined;
	return useMemo(() => {
		if (name === undefined || children === undefined || summary === undefined) return undefined;
		const session = summary?.session ?? null;
		const sessions = children.rows
			.filter((row): row is SessionRow => row.kind === SessionWorkspace.name && row.presence.kind === "present")
			.sort((a, b) => b.presence.touchedAt - a.presence.touchedAt);
		return {
			name,
			about: summary?.about ?? "",
			face: faceUrl(summary?.face ?? "", captain),
			chosen: shownFace(summary?.face ?? "", captain),
			proposal: summary?.proposal ?? "",
			session,
			chat: sessions.find((row) => row.workspace === session),
			crew: sessions.filter((row) => row.workspace !== session),
		};
	}, [captain, name, children, summary]);
}

/** Session row `row`'s status. */
export const statusOf = (row: SessionRow): SessionStatus => markOf(row.presence as RowStatus);

/** How many of `crew` work now. */
export const workingIn = (crew: readonly SessionRow[]): number =>
	crew.filter((row) => statusOf(row) === "working").length;

/**
 * `crew` in two: `current`, what works, failed, waits for the person or has an answer they haven't seen; `done`, the
 * rest, whose work the captain has heard of.
 */
export function crewByState(crew: readonly SessionRow[], asked: { has(session: WorkspaceId): boolean }) {
	const isDone = (row: SessionRow) => statusOf(row) === "idle" && !asked.has(row.workspace);
	return { current: crew.filter((row) => !isDone(row)), done: crew.filter(isDone) };
}

/** The groups of the crew's card, in its order: `done` has the new answers first, `crew`'s order kept otherwise. */
export function crewInGroups(crew: readonly SessionRow[], asked: { has(session: WorkspaceId): boolean }) {
	const needsYou = crew.filter((row) => asked.has(row.workspace));
	const rest = crew.filter((row) => !asked.has(row.workspace));
	const of = (status: SessionStatus) => rest.filter((row) => statusOf(row) === status);
	return { needsYou, failed: of("failed"), working: of("working"), done: [...of("unread"), ...of("idle")] };
}
