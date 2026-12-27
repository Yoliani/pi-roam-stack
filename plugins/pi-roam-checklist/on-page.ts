// What the page knows of a checklist: the list, and whether anybody works on it now.

import { RequestInbox, type SessionId } from "@earendil-works/pi-roam/v1";
import { type Hold, useAction, useHeld, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useState } from "react";
import { SessionChecklist } from "./contract.ts";

const READ = ["list", "earlier"] as const;
type Ready = Extract<Hold<typeof SessionChecklist, typeof READ>, { kind: "ready" }>["held"];
/** What a person who may write in the chat can do; `undefined` for one who may only look. */
export type Edits = Ready["can"]["send"];

export function useChecklist(session: SessionId): Ready | undefined {
	const hold = useHeld(
		SessionChecklist,
		useMemo(() => ({ session }), [session]),
		READ,
	);
	return hold.kind === "ready" ? hold.held : undefined;
}

/** `working`: an agent of the session runs now; `waiting`: a question of it waits for this person; else `paused`. */
export type Activity = "working" | "waiting" | "paused";

/** A question comes first: an agent that waits for its answer counts as running too. */
export const activityOf = (busy: number, isAsked: boolean): Activity =>
	isAsked ? "waiting" : busy > 0 ? "working" : "paused";

const ACTIVITY = ["activity"] as const;

export function useActivity(session: SessionId): Activity {
	const hold = useWorkspace(session, ACTIVITY);
	const busy = hold.kind === "ready" ? hold.held.data.activity.summary?.busy : 0;
	return activityOf(typeof busy === "number" ? busy : 0, useIsAsked(session));
}

const REVISION = ["revision"] as const;
const PAGE = 100;

/** Whether the session asks this person something, by their Inbox. */
function useIsAsked(session: SessionId): boolean {
	const hold = useHeld(RequestInbox, {}, REVISION);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const { overlap } = useAction(held);
	const [asking, setAsking] = useState<SessionId>();
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new revision is what asks for another read
	useEffect(() => {
		if (held === undefined) return;
		let isCurrent = true;
		void overlap(async (ctx) => {
			let after: Parameters<typeof held.plain.actionablePage>[0]["after"];
			do {
				const page = await held.plain.actionablePage(
					{ limit: PAGE, ...(after === undefined ? {} : { after }) },
					ctx,
				);
				if (page.rows.some(({ conversation }) => conversation?.session === session)) return true;
				after = page.next;
			} while (isCurrent && after !== undefined);
			return false;
		}).then((reply) => {
			if (isCurrent && reply.kind === "done") setAsking(reply.value ? session : undefined);
		});
		return () => {
			isCurrent = false;
		};
	}, [held, revision, overlap, session]);
	return asking === session;
}
