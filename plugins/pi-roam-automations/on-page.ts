// The person's automations on the page, read again whenever one changes, and how each one stands in a line.

import { type MessagesOf, PI_WORKSPACE, type ThingId, type Translator } from "@earendil-works/pi-roam/v1";
import {
	type Hold,
	type Owned,
	type Target,
	useAction,
	useHeld,
	useRolePlaces,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useState } from "react";
import { AutomationsPage } from "./contract.ts";
import type { messages } from "./messages.ts";
import { type AutomationId, type AutomationRow, type CheckResult, type GitHubState, Mine, type RunRow } from "./own.ts";
import { MyReminders, type ReminderRow } from "./reminder.ts";
import type { GitHubWhen, When } from "./when.ts";

const REVISION = ["revision"] as const;
const INFO = ["info"] as const;
const NO_FILTER = {};

type MineHeld = Extract<Hold<typeof Mine, typeof REVISION>, { kind: "ready" }>["held"];
/** The calls on the person's automations. */
export type Calls = MineHeld["plain"];

type Read<T, C = Calls> =
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly value: T; readonly calls: C };
export type MineNow = Read<readonly AutomationRow[]>;

const LOADING = { kind: "loading" } as const;

/** What a hold of `Mine` and one of `MyReminders` have in common. */
type Revised<C> =
	| { readonly kind: "loading" | "unavailable" }
	| { readonly kind: "failed"; readonly error: string }
	| {
			readonly kind: "ready";
			readonly held: Owned & { readonly data: { readonly revision: number }; readonly plain: C };
	  };

/** What `read` answers, asked again at each change `hold`'s revision tells of. */
function useRead<C, T>(
	hold: Revised<C>,
	key: string,
	read: (calls: C, ctx: Parameters<Calls["list"]>[1]) => Promise<T>,
): Read<T, C> {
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

const NO_PARAMS = {};

export const useMine = (): MineNow =>
	useRead(useHeld(Mine, NO_PARAMS, REVISION), "list", async (calls, ctx) => (await calls.list({}, ctx)).automations);

/** Whether the person can have an automation wait for GitHub. */
export const useGitHub = (): Read<GitHubState> =>
	useRead(useHeld(Mine, NO_PARAMS, REVISION), "github", async (calls, ctx) => (await calls.github({}, ctx)).state);

/** The runs of `automation`, the newest first. */
export const useRuns = (automation: AutomationId): Read<readonly RunRow[]> =>
	useRead(
		useHeld(Mine, NO_PARAMS, REVISION),
		automation,
		async (calls, ctx) => (await calls.runs({ automation }, ctx)).runs,
	);

type RemindersHeld = Extract<Hold<typeof MyReminders, typeof REVISION>, { kind: "ready" }>["held"];
/** The calls on the person's reminders. */
export type ReminderCalls = RemindersHeld["plain"];

/** The person's reminders, the earliest first. */
export const useReminders = (): Read<readonly ReminderRow[], ReminderCalls> =>
	useRead(
		useHeld(MyReminders, NO_PARAMS, REVISION),
		"reminders",
		async (calls, ctx) => (await calls.list({}, ctx)).reminders,
	);

/**
 * The page's address as a target; `undefined` while it is looked for. It lives in Pi and shows in every place below, so
 * a person let in on one project alone reaches it from there.
 */
export function usePageTarget(): Target | undefined {
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const info = pi.kind === "ready" ? pi.held.data.info : undefined;
	const places = useRolePlaces(PI_WORKSPACE, NO_FILTER);
	const first = places.kind === "ready" ? places.rows[0]?.workspace : undefined;
	// Pi by its own id: `PI_WORKSPACE` is empty, which a hold takes and an address doesn't.
	const workspace = info?.present === true ? info.workspace : pi.kind === "loading" ? undefined : first;
	const things = useThings(workspace ?? PI_WORKSPACE, { kind: AutomationsPage });
	const thing: ThingId | undefined = things.kind === "ready" ? things.rows.at(-1)?.thing : undefined;
	return useMemo(
		() => (thing === undefined || workspace === undefined ? undefined : { kind: "thing", workspace, thing }),
		[workspace, thing],
	);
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

export type Say = Translator<typeof messages.namespace, MessagesOf<typeof messages>>;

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
		case "github":
			return t("github", when.event, repositoryOf(when), when.branch);
	}
}

/** How a command ended, in words. */
export const resultWords = ({ exit, timedOut, seconds }: CheckResult, t: Say): string =>
	t("result", exit ?? 0, timedOut, seconds);

/** A repository as people write it, with its host where that isn't GitHub's own. */
export const repositoryOf = ({ host, owner, repo }: GitHubWhen): string =>
	`${host === "github.com" ? "" : `${host}/`}${owner}/${repo}`;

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

export function standingOf({ paused, last, nextAt, trouble, troubleDetail, when }: AutomationRow, t: Say): Standing {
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
		case "often":
			return { kind: "look", words: t("pausedOften") };
		case "checks":
			return { kind: "look", words: t("pausedChecks") };
		case "repoGone":
			return { kind: "look", words: t("pausedRepoGone") };
		default:
			return { kind: "look", words: t("pausedLost", paused) };
	}
	if (last !== null && isOpen(last)) return { kind: "busy", words: t("runs", last.state) };
	if (trouble !== "") return { kind: "look", words: t("hearsNothing", trouble, troubleDetail) };
	if (last?.state === "failed") return { kind: "look", words: t("lastFailed", last.why) };
	if (when.kind === "github" && nextAt === 0) return { kind: "next", words: t("listens") };
	return nextAt === 0 ? { kind: "over", words: t("over") } : { kind: "next", words: t("next", nextAt) };
}

const ORDER: Record<Standing["kind"], number> = { asks: 0, look: 1, busy: 2, next: 3, paused: 4, over: 5 };

/** Whether `standing` is something its reader should see to. */
export const needsLook = ({ kind }: Standing) => kind === "asks" || kind === "look";

/** `rows` with what each says of itself: what asks for a look first, then by the next run. */
export const inOrder = (rows: readonly AutomationRow[], t: Say) =>
	rows
		.map((row) => ({ row, standing: standingOf(row, t) }))
		.sort((a, b) => ORDER[a.standing.kind] - ORDER[b.standing.kind] || a.row.nextAt - b.row.nextAt);
