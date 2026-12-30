// The captains of this repository's Captains plugin, by its names: it need not be installed. Whose words direct a
// captain is its rule alone, so it is asked each time and copied nowhere. Without it, or with an older one that doesn't
// say, no guest writes to a captain and nobody can pick one.

import {
	arr,
	method,
	obj,
	PersonId,
	PI_WORKSPACE,
	type PluginName,
	plugin,
	RolePlaces,
	reportError,
	SessionId,
	str,
	type ThingId,
	until,
	WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { type ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import type { GuestsContext } from "../plugin.ts";
import type { CaptainPick } from "../state.ts";
import { keyOf, livesIn } from "./access.ts";

const CAPTAINS = "edgardo.captains";
/** Its first version that says it. */
const SINCE = [0, 16, 0];
const PATIENCE = 8_000;
/** Captains takes no more in one question. */
const AT_ONCE = 100;

const Captain = obj({ captain: WorkspaceId, session: SessionId, name: str(), about: str() });
export type Captain = { captain: WorkspaceId; session: SessionId; name: string; about: string };

const Steering = plugin(CAPTAINS).local("steering", {
	version: 1,
	params: {},
	members: {
		/** Of `captains`, those `person`'s words direct now. One archived, gone or without its chat is left out. */
		among: method(obj({ person: PersonId, captains: arr(WorkspaceId) }), arr(Captain)),
	},
});

/** Whether a Captains that says it runs here. */
export function captainsHere(runtime: ServerRuntime): boolean {
	const row = runtime.plugins.rows().byName(CAPTAINS as PluginName);
	return (
		row !== undefined &&
		!runtime.excluded().includes(CAPTAINS as PluginName) &&
		isSince(row.manifest?.version ?? "", SINCE)
	);
}

/** Whether `version` is `since` or later. */
export function isSince(version: string, since: readonly number[]): boolean {
	const parts = version.split(/[.-]/, 3).map(Number);
	for (const [index, least] of since.entries()) {
		const part = parts[index] ?? Number.NaN;
		if (part !== least) return part > least;
	}
	return true;
}

/** Those of `captains` that `person`'s words direct; `undefined` when that can't be known now. */
export async function directedBy(
	person: PersonId,
	captains: readonly WorkspaceId[],
	runtime: ServerRuntime,
	root: GuestsContext,
): Promise<readonly Captain[] | undefined> {
	if (!captainsHere(runtime)) return undefined;
	if (captains.length === 0) return [];
	try {
		return await runtime.host.root(
			async (own) => {
				const steering = await own.get(Steering, {});
				const found: Captain[] = [];
				for (let from = 0; from < captains.length; from += AT_ONCE)
					found.push(...(await steering.among({ person, captains: captains.slice(from, from + AT_ONCE) }, own)));
				return found;
			},
			withAbortSignal(AbortSignal.timeout(PATIENCE), root),
		);
	} catch (error) {
		root.abortSignal?.throwIfAborted();
		reportError("guests: Captains didn't say whose words direct a captain", error, root);
		return undefined;
	}
}

/** The captains person `person` may pick: `own` is a context as them, so that only places they see are asked about. */
export async function choicesOf(
	person: PersonId,
	runtime: ServerRuntime,
	root: GuestsContext,
	own: GuestsContext,
): Promise<readonly Captain[] | undefined> {
	if (!captainsHere(runtime)) return undefined;
	const query = { under: PI_WORKSPACE, kind: `${CAPTAINS}.captain`, containers: false, makes: "", activity: false };
	const { list } = await own.get(RolePlaces, query);
	const { rows } = await until(list, () => true, own);
	const places = rows.map(({ workspace }) => workspace);
	return directedBy(person, places, runtime, root);
}

/**
 * Whether a pick still stands: the captain is there with the chat it was picked with, and whoever picked it directs it
 * and sets up the guest. `unknown`: it can't be told now; nothing is sent then, and nothing ends.
 */
export async function standing(
	{ guest, captain, chat, by }: Readonly<CaptainPick>,
	runtime: ServerRuntime,
	root: GuestsContext,
): Promise<Captain | "ended" | "unknown"> {
	const directed = await directedBy(by, [captain], runtime, root);
	if (directed === undefined) return "unknown";
	const found = directed.find((each) => each.captain === captain);
	if (found === undefined || found.session !== chat) return "ended";
	const workspace = await livesIn(guest, root);
	// The guest's own project is archived: it rests.
	if (workspace === undefined) return "unknown";
	return (await maySetUp(by, guest, workspace, root)) ? found : "ended";
}

async function maySetUp(person: PersonId, guest: ThingId, workspace: WorkspaceId, root: GuestsContext) {
	const things = await root.get(Things, {});
	const answer = await things.answerOf({ workspace, thing: guest, callerKey: keyOf(person) }, root);
	return answer?.ticks.includes("configure") ?? false;
}
