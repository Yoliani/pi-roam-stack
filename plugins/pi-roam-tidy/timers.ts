// The sessions that another plugin's timers are to wake. Pi lists no such timers, so each plugin that has some says so
// itself: this repository's Automations does, from its version 0.1.3. One that is too old leaves it open, and then no
// session counts as finished. What a session's own worker has stored to wake it, such as a captain's reminder, is seen
// there (`last-look.ts`).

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

export function isSince(version: string): boolean {
	const parts = version.split(/[.-]/, 3).map(Number);
	for (const [index, least] of SINCE.entries()) {
		const part = parts[index] ?? Number.NaN;
		if (part !== least) return part > least;
	}
	return true;
}
