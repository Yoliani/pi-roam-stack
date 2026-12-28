// The sessions that another plugin's timers are to wake. Pi lists no such timers, so each plugin that has some says so
// itself: this repository's Automations does, from its version 0.1.3. One that is too old leaves it open, and then no
// session counts as finished. What a session's own worker has stored to wake it, such as a captain's reminder, is seen
// there (`last-look.ts`).
//
// Also the sessions in which this repository's Shell has a command running in the background, or one to tell of: it
// says so the same way, from its first version.

import {
	arr,
	type Ctx,
	method,
	obj,
	type PiRoamPrincipal,
	type PluginName,
	plugin,
	reportError,
	SessionId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import type { ServerRuntime } from "@earendil-works/pi-roam/v1/server";

const AUTOMATIONS = "edgardo.automations";
/** Its `wakes.ts`, by its name: it need not be installed. */
const Woken = plugin(AUTOMATIONS).local("woken", {
	version: 1,
	params: {},
	members: { among: method(obj({ sessions: arr(SessionId) }), arr(SessionId)) },
});
/** Its first version that says it. */
const SINCE = [0, 1, 3];
const SHELL = "edgardo.shell";
/** Its `own.ts`, by its name. */
const Running = plugin(SHELL).local("running", {
	version: 1,
	params: {},
	members: { among: method(obj({ sessions: arr(SessionId) }), arr(SessionId)) },
});
const PATIENCE = 8_000;

export type Timers = {
	readonly woken: ReadonlySet<string>;
	/** The plugins here that don't say what they wake, by their titles. */
	readonly silent: readonly string[];
};

/** What the plugins on this Pi will wake among `sessions`; `root` is the server's. */
export async function timersOf(
	sessions: readonly SessionId[],
	runtime: ServerRuntime,
	root: Ctx<PiRoamPrincipal>,
): Promise<Timers> {
	const row = runtime.plugins.rows().byName(AUTOMATIONS as PluginName);
	if (row === undefined || runtime.excluded().includes(AUTOMATIONS as PluginName))
		return { woken: new Set(), silent: [] };
	const silent = { woken: new Set<string>(), silent: [row.manifest?.title ?? AUTOMATIONS] };
	if (!isSince(row.manifest?.version ?? "")) return silent;
	try {
		const woken = await runtime.host.root(
			async (own) => (await own.get(Woken, {})).among({ sessions: [...sessions] }, own),
			withAbortSignal(AbortSignal.timeout(PATIENCE), root),
		);
		return { woken: new Set(woken), silent: [] };
	} catch (error) {
		root.abortSignal?.throwIfAborted();
		reportError("tidy: Automations didn't say which sessions it wakes", error, root);
		return silent;
	}
}

/** Whether `version` is `since` or later. */
export function isSince(version: string, since: readonly number[] = SINCE): boolean {
	const parts = version.split(/[.-]/, 3).map(Number);
	for (const [index, least] of since.entries()) {
		const part = parts[index] ?? Number.NaN;
		if (part !== least) return part > least;
	}
	return true;
}

export type Commands = {
	readonly running: ReadonlySet<string>;
	/** Whether Shell is here and doesn't say: any session may have one then. */
	readonly isSilent: boolean;
};

/** Among `sessions`, those in which Shell runs a command; none where it isn't installed or is switched off. */
export async function commandsIn(
	sessions: readonly SessionId[],
	runtime: ServerRuntime,
	root: Ctx<PiRoamPrincipal>,
): Promise<Commands> {
	const row = runtime.plugins.rows().byName(SHELL as PluginName);
	if (row === undefined || runtime.excluded().includes(SHELL as PluginName))
		return { running: new Set(), isSilent: false };
	try {
		const running = await runtime.host.root(
			async (own) => (await own.get(Running, {})).among({ sessions: [...sessions] }, own),
			withAbortSignal(AbortSignal.timeout(PATIENCE), root),
		);
		return { running: new Set(running), isSilent: false };
	} catch (error) {
		root.abortSignal?.throwIfAborted();
		reportError("tidy: Shell didn't say in which sessions a command runs", error, root);
		return { running: new Set(), isSilent: true };
	}
}
