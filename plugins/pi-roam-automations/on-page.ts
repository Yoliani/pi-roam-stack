// The person's automations on the page, read again whenever one changes, and how each one stands in a line.

import type { MessagesOf, ThingId, Translator, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type Hold, type Target, useAction, useHeld, useThings } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useState } from "react";
import { AutomationsPage } from "./contract.ts";
import type { messages } from "./messages.ts";
import { type AutomationId, type AutomationRow, Mine, type RunRow } from "./own.ts";
import type { When } from "./when.ts";

const REVISION = ["revision"] as const;

type MineHeld = Extract<Hold<typeof Mine, typeof REVISION>, { kind: "ready" }>["held"];
/** The calls on the person's automations. */
export type Calls = MineHeld["plain"];

type Read<T> =
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly value: T; readonly calls: Calls };
export type MineNow = Read<readonly AutomationRow[]>;

const LOADING = { kind: "loading" } as const;

/** What `read` answers, asked again at each change of any automation. */
function useRead<T>(key: string, read: (calls: Calls, ctx: Parameters<Calls["list"]>[1]) => Promise<T>): Read<T> {
	const hold = useHeld(Mine, {}, REVISION);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const { overlap } = useAction(held);
	const [now, setNow] = useState<{ readonly key: string; readonly value?: T; readonly error?: string }>();
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new revision or key is what asks for another read
	useEffect(() => {
		if (held === undefined) return;
		let current = true;
		void overlap((ctx) => read(held.plain, ctx)).then((reply) => {
			if (!current) return;
			if (reply.kind === "done") setNow({ key, value: reply.value });
			// What was read before stays: only a first read that failed has nothing to show.
			else if (reply.kind === "failed")
				setNow((before) =>
					before?.key === key && before.value !== undefined ? before : { key, error: reply.error },
				);
		});
		return () => {
			current = false;
		};
	}, [held, revision, key, overlap]);
	return useMemo(() => {
		if (hold.kind === "failed") return { kind: "failed", error: hold.error };
		if (held === undefined || now?.key !== key) return LOADING;
		if (now.error !== undefined) return { kind: "failed", error: now.error };
		return { kind: "ready", value: now.value as T, calls: held.plain };
	}, [hold, held, now, key]);
}

export const useMine = (): MineNow => useRead("list", async (calls, ctx) => (await calls.list({}, ctx)).automations);

/** The runs of `automation`, the newest first. */
export const useRuns = (automation: AutomationId): Read<readonly RunRow[]> =>
	useRead(automation, async (calls, ctx) => (await calls.runs({ automation }, ctx)).runs);

/** The page's address as a target, seen from `workspace`; `undefined` where the reader has none. */
export function usePageTarget(workspace: WorkspaceId): Target | undefined {
	const things = useThings(workspace, { kind: AutomationsPage });
	const thing: ThingId | undefined = things.kind === "ready" ? things.rows.at(-1)?.thing : undefined;
	return useMemo(() => (thing === undefined ? undefined : { kind: "thing", workspace, thing }), [workspace, thing]);
}

/** The time now, renewed while something shows how far away another is. */
export function useNow(): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 20_000);
		return () => clearInterval(timer);
	}, []);
	return now;
}

type Say = Translator<typeof messages.namespace, MessagesOf<typeof messages>>;

/** This browser's time zone. */
export const ownZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** `when` in words, its zone only where it isn't the reader's. */
export function whenWords(when: When, t: Say): string {
	switch (when.kind) {
		case "once":
			return t("once", when.day, when.time, when.zone === ownZone() ? "" : when.zone);
		case "every":
			return t("every", when.minutes);
		case "clock":
			return t("clock", when.time, inWeek(when.days).join(), when.zone === ownZone() ? "" : when.zone);
	}
}

const WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const inWeek = (days: readonly string[]) => WEEK.filter((day) => days.includes(day));

/** How long until `at`, in a rail's few letters. */
export function untilWords(at: number, now: number, t: Say): string {
	const minutes = Math.ceil((at - now) / 60_000);
	if (minutes <= 0) return t("now");
	if (minutes < 60) return t("inMinutes", minutes);
	const hours = Math.round(minutes / 60);
	return hours < 48 ? t("inHours", hours) : t("inDays", Math.round(hours / 24));
}

export const isOpen = (run: RunRow | null): boolean => run !== null && run.endedAt === 0;

/** What an automation asks of its reader: `asks`, a run waits for an answer; `look`, it stopped or failed; `busy`, a run goes on. */
export type Standing = { readonly kind: "asks" | "look" | "busy" | "paused" | "over" | "next"; readonly words: string };

export function standingOf({ paused, last, nextAt }: AutomationRow, t: Say): Standing {
	if (last?.state === "waiting") return { kind: "asks", words: t("waitsForYou") };
	switch (paused) {
		case "":
			break;
		case "person":
			return { kind: "paused", words: t("paused") };
		case "agent":
			return { kind: "paused", words: t("pausedByAgent") };
		case "failures":
			return { kind: "look", words: t("pausedFailures") };
		case "limit":
			return { kind: "look", words: t("pausedLimit") };
		default:
			return { kind: "look", words: t("pausedLost", paused) };
	}
	if (last !== null && isOpen(last)) return { kind: "busy", words: t("runs", last.state) };
	if (last?.state === "failed") return { kind: "look", words: t("lastFailed", last.why) };
	return nextAt === 0 ? { kind: "over", words: t("over") } : { kind: "next", words: t("next", nextAt) };
}

const ORDER: Record<Standing["kind"], number> = { asks: 0, look: 0, busy: 1, next: 2, paused: 3, over: 4 };

/** Whether `standing` is something its reader should see to. */
export const needsLook = ({ kind }: Standing) => kind === "asks" || kind === "look";

/** `rows` with what each says of itself: what asks for a look first, then by the next run. */
export const inOrder = (rows: readonly AutomationRow[], t: Say) =>
	rows
		.map((row) => ({ row, standing: standingOf(row, t) }))
		.sort((a, b) => ORDER[a.standing.kind] - ORDER[b.standing.kind] || a.row.nextAt - b.row.nextAt);
