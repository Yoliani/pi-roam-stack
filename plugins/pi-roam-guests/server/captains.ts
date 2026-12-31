// The captains of this repository's Captains plugin, by its names: it need not be installed. Whose words direct a
// captain is its rule alone, so it is asked each time and copied nowhere. Without it, or with an older one that doesn't
// say, no guest writes to a captain and nobody can pick one.

import {
	arr,
	idOf,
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
	ThingsList,
	until,
	WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { type ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import { HARNESS_KINDS } from "../harness-models.ts";
import type { GuestsContext } from "../plugin.ts";
import type { CaptainPick } from "../state.ts";
import { keyOf, livesIn, placeOf } from "./access.ts";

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
 * and sets up the guest. The same is asked of whoever lifted the lock there. `unknown`: it can't be told now; nothing is sent then, and nothing ends.
 */
export async function standing(
	{ guest, captain, chat, by }: Pick<CaptainPick, "guest" | "captain" | "chat" | "by">,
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

/**
 * Whether the model of a captain's chat is a harness, which the lock can't hold; `undefined` when that can't be told
 * now. A chat without a model has none.
 */
export async function isHarness(chat: SessionId, root: GuestsContext): Promise<boolean | undefined> {
	try {
		const { list } = await root.get(ThingsList, { workspace: placeOf(chat), kind: AgentKind.name, from: "" });
		const [row] = (await until(list, () => true, root)).rows;
		const thing = row === undefined ? undefined : idOf(AgentKind, row);
		if (thing === undefined) return undefined;
		const agent = await root.get(AgentKind.contract, { workspace: placeOf(chat), thing });
		const conversation = await until(agent.main, () => true, root);
		if (conversation === null) return undefined;
		const { model } = await root.get(ConversationChoice, { session: chat, conversation });
		const now = await until(model, () => true, root);
		if (now === null) return false;
		const kind = await (await root.get(Things, {})).kindOf({ thing: now.provider }, root);
		return kind === null ? undefined : HARNESS_KINDS.has(kind);
	} catch (error) {
		root.abortSignal?.throwIfAborted();
		reportError("guests: a captain's model could not be told", error, root);
		return undefined;
	}
}
