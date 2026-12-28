// What a person snoozed in this repository's Machines sidebar, from its version 0.7.0: their own marks on a session,
// known here by their names. A mark says so until the person opens the session again, so one whose time has passed, or
// that is back and not opened yet, still has it.
//
// Pi leaves a mark that no plugin declares out of every row, which looks like no snooze at all. So where that sidebar is
// here, a list by the mark says first whether it can be read: it has every session, or, while nobody declares it, none.

import {
	anyOf,
	type Ctx,
	marked,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type PluginName,
	plugin,
	reportError,
	SelectionList,
	until,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import type { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { tidyPlugin } from "./plugin.ts";
import { AllSessions } from "./selections.ts";
import { isSince } from "./timers.ts";

const MACHINES = "edgardo.machines";
/** Its first version that snoozes. */
const SINCE = [0, 7, 0];
const { id } = plugin(MACHINES);
export const SNOOZED = id("snoozed");
/** When it comes back, or that it did, as JSON. */
export const TERMS = id("snooze");
const PATIENCE = 8_000;

/** Every session, by the mark, on or off: empty while nobody declares it. */
export const ByMark = tidyPlugin.selection("by-snooze", {
	kinds: [SessionWorkspace],
	depth: "below",
	where: anyOf(marked({ name: SNOOZED }, true), marked({ name: SNOOZED }, false)),
	sort: [],
});

/** `until`: when it comes back, `0` once it needs the person; left out, that can't be read. */
export type Snooze = { readonly kind: "snoozed"; readonly until?: number } | { readonly kind: "back" };

/** What a person's marks on a session say of it. */
export function snoozeIn(marks: Readonly<Record<string, unknown>>): Snooze | undefined {
	if (marks[SNOOZED] !== true) return undefined;
	try {
		const terms = JSON.parse(String(marks[TERMS])) as { kind?: unknown; until?: unknown } | null;
		if (terms?.kind === "back") return { kind: "back" };
		if (terms?.kind === "until" && Number.isSafeInteger(terms.until) && Number(terms.until) >= 0)
			return { kind: "snoozed", until: Number(terms.until) };
	} catch {
		// Written by a later version: snoozed all the same.
	}
	return { kind: "snoozed" };
}

/** Whether snoozes are to be heeded: `none`, no such sidebar is here; `unknown`, it is and its marks can't be read. */
export type Snoozes = "none" | "known" | "unknown";

/** `root` is the server's. */
export async function snoozesOn(runtime: ServerRuntime, root: Ctx<PiRoamPrincipal>): Promise<Snoozes> {
	const row = runtime.plugins.rows().byName(MACHINES as PluginName);
	if (row === undefined || runtime.excluded().includes(MACHINES as PluginName)) return "none";
	if (!isSince(row.manifest?.version ?? "", SINCE)) return "none";
	try {
		return await runtime.host.root(
			async (own) => {
				const hasSome = async (selection: string) => {
					const params = { screen: tidyPlugin.id("snoozes"), selection, workspace: PI_WORKSPACE };
					return (await until((await own.get(SelectionList, params)).list, () => true, own)).rows.length > 0;
				};
				return (await hasSome(ByMark.name)) || !(await hasSome(AllSessions.name)) ? "known" : "unknown";
			},
			withAbortSignal(AbortSignal.timeout(PATIENCE), root),
		);
	} catch (error) {
		root.abortSignal?.throwIfAborted();
		reportError("tidy: which sessions are snoozed can't be read", error, root);
		return "unknown";
	}
}
