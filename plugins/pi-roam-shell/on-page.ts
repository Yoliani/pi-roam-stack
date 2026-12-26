// A session's commands on the page, read again with each change the server tells of.

import type { MessagesOf, SessionId, Translator } from "@earendil-works/pi-roam/v1";
import { type Hold, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useState } from "react";
import type { messages } from "./messages.ts";
import { type CommandId, type CommandRow, SessionCommands } from "./own.ts";

const REVISION = ["revision"] as const;
type Held = Extract<Hold<typeof SessionCommands, typeof REVISION>, { kind: "ready" }>["held"];
export type Calls = Held["plain"];

export type Read<T> =
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly value: T; readonly calls: Calls };
const LOADING = { kind: "loading" } as const;

/** What `read` answers, asked again at each change; `key` names what is asked for. */
function useRead<T>(
	session: SessionId,
	key: string,
	read: (calls: Calls, ctx: Parameters<Calls["list"]>[1]) => Promise<T>,
): Read<T> {
	const params = useMemo(() => ({ session }), [session]);
	const hold = useHeld(SessionCommands, params, REVISION);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const { overlap } = useAction(held);
	const [now, setNow] = useState<{ readonly key: string; readonly value?: T; readonly error?: string }>();
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new revision or key is what asks for another read
	useEffect(() => {
		if (held === undefined) return;
		let isCurrent = true;
		void overlap((ctx) => read(held.plain, ctx)).then((reply) => {
			if (!isCurrent) return;
			if (reply.kind === "done") setNow({ key, value: reply.value });
			// What was read before stays: only a first read that failed has nothing to show.
			else if (reply.kind === "failed")
				setNow((before) =>
					before?.key === key && before.value !== undefined ? before : { key, error: reply.error },
				);
		});
		return () => {
			isCurrent = false;
		};
	}, [held, revision, key, overlap]);
	return useMemo(() => {
		if (hold.kind === "failed") return { kind: "failed", error: hold.error };
		if (held === undefined || now?.key !== key) return LOADING;
		if (now.error !== undefined) return { kind: "failed", error: now.error };
		return { kind: "ready", value: now.value as T, calls: held.plain };
	}, [hold, held, now, key]);
}

/** A `bash` call the agent waits for. */
export type WaitingCall = { readonly call: string; readonly command: string; readonly startedAt: number };
export type SessionNow = { readonly commands: readonly CommandRow[]; readonly waiting: readonly WaitingCall[] };

export const useCommands = (session: SessionId): Read<SessionNow> =>
	useRead(session, session, (calls, ctx) => calls.list({}, ctx));

export const useOutput = (session: SessionId, id: CommandId) =>
	useRead(session, `${session} ${id}`, (calls, ctx) => calls.output({ id }, ctx));

/** The time now, renewed every second while `isOn`. */
export function useNow(isOn: boolean): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		if (!isOn) return;
		setNow(Date.now());
		const timer = setInterval(() => setNow(Date.now()), 1_000);
		return () => clearInterval(timer);
	}, [isOn]);
	return now;
}

export type Say = Translator<typeof messages.namespace, MessagesOf<typeof messages>>;

/** How a command stands, in words; `isBad`: it ended as nobody wanted. */
export function standing(row: CommandRow, now: number, t: Say): { readonly words: string; readonly isBad: boolean } {
	if (row.running && row.shell !== null && !row.isAway)
		return {
			words: row.shell.busy === "" ? t("shellRests") : t("shellRuns", inLine(row.shell.busy).slice(0, 120)),
			isBad: false,
		};
	if (row.running)
		return row.isAway
			? { words: t("away"), isBad: true }
			: { words: t("runsFor", Math.max(0, Math.floor((now - row.startedAt) / 1_000))), isBad: false };
	switch (row.why) {
		case "person":
			return { words: t("whyPerson"), isBad: false };
		case "agent":
			return { words: t("whyAgent"), isBad: false };
		case "archived":
			return { words: t("whyArchived"), isBad: false };
		case "restarted":
			return { words: t("whyRestarted"), isBad: true };
		case "lost":
			return { words: t("whyLost"), isBad: true };
		case "notStarted":
			return { words: t("whyNotStarted"), isBad: true };
		case "":
			if (row.exitCode === 0) return { words: t("done"), isBad: false };
			return { words: row.exitCode === null ? t("whyLost") : t("exit", row.exitCode), isBad: true };
	}
}

/** A command in a line. */
export const inLine = (command: string) => command.replace(/\s+/g, " ").trim();

/** Whether a command runs: a named shell at rest is only open. */
export const isAtWork = (row: CommandRow) => row.running && row.shell?.busy !== "";
