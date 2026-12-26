// What the plugin's page parts share: the person's archives and rule, read again whenever one changes, the page's own
// address, and which sessions a list opened from a machine is of.

import { PI_WORKSPACE, type SessionId, type ThingId } from "@earendil-works/pi-roam/v1";
import {
	type Hold,
	type Target,
	useAction,
	useHeld,
	useRolePlaces,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useMemo, useState } from "react";
import { TidyPage } from "./contract.ts";
import { type Job, Mine } from "./own.ts";

const NO_READ = [] as const;
const REVISION = ["revision"] as const;
const JOB = ["job"] as const;
const INFO = ["info"] as const;
const NO_FILTER = {};

type MineHeld = Extract<Hold<typeof Mine, typeof NO_READ>, { kind: "ready" }>["held"];
/** The calls on what is the person's. */
export type Calls = MineHeld["plain"];

export type Read<T> =
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly value: T };

const LOADING = { kind: "loading" } as const;

/** The calls; `undefined`: not there yet, or why not. */
export function useCalls(): { readonly calls: Calls | undefined; readonly error: string | undefined } {
	const hold = useHeld(Mine, {}, NO_READ);
	return {
		calls: hold.kind === "ready" ? hold.held.plain : undefined,
		error: hold.kind === "failed" ? hold.error : undefined,
	};
}

/** What is being archived for the person now, or was last. */
export function useJob(): Job | null {
	const hold = useHeld(Mine, {}, JOB);
	return hold.kind === "ready" ? hold.held.data.job : null;
}

/** What `read` answers, asked again for another `key` and, unless `once`, at each change. */
export function useRead<T>(
	key: string,
	read: (calls: Calls, ctx: Parameters<Calls["rule"]>[1]) => Promise<T>,
	once = false,
): Read<T> {
	const hold = useHeld(Mine, {}, once ? NO_READ : REVISION);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const calls = held?.plain;
	const revision = held !== undefined && "revision" in held.data ? held.data.revision : 0;
	const { overlap } = useAction(held);
	const [now, setNow] = useState<{ readonly key: string; readonly value?: T; readonly error?: string }>();
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new revision or key is what asks for another read
	useEffect(() => {
		if (calls === undefined) return;
		let current = true;
		void overlap((ctx) => read(calls, ctx)).then((reply) => {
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
	}, [calls, revision, key, overlap]);
	return useMemo(() => {
		if (hold.kind === "failed") return { kind: "failed", error: hold.error };
		if (now?.key !== key) return LOADING;
		if (now.error !== undefined) return { kind: "failed", error: now.error };
		return { kind: "ready", value: now.value as T };
	}, [hold, now, key]);
}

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
	const things = useThings(workspace ?? PI_WORKSPACE, { kind: TidyPage });
	const thing: ThingId | undefined = things.kind === "ready" ? things.rows.at(-1)?.thing : undefined;
	return useMemo(
		() => (thing === undefined || workspace === undefined ? undefined : { kind: "thing", workspace, thing }),
		[workspace, thing],
	);
}

/** The sessions under each machine whose list was opened on this page: too many for an address. */
const ofMachine = new Map<string, readonly SessionId[]>();
export const rememberMachine = (machine: string, sessions: readonly SessionId[]) =>
	void ofMachine.set(machine, sessions);
export const sessionsOf = (machine: string) => ofMachine.get(machine);

const DAY = 24 * 60 * 60_000;
export const daysOf = (ms: number): number => Math.floor(ms / DAY);
