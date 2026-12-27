// Whether a captain is quiet: nothing of its crew is at work, and nobody waits for anybody. What still waits is not
// put away with its context.

import { type Ctx, type PiRoamPrincipal, type SessionId, SessionRequests } from "@earendil-works/pi-roam/v1";
import type { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { openIn } from "./goals.ts";
import { crewOf } from "./members.ts";
import type { Led } from "./starts.ts";
import { CaptainStore, GOALS_SHOWN } from "./store.ts";
import { isOpen } from "./tagging.ts";
import { summaryOf } from "./transcript.ts";

/** The shortest time a person may choose, in ms. */
export const REST_LEAST = 30 * 60_000;

/** Whether captain `led` is quiet now. */
export async function isQuiet(host: ServerRuntime["host"], led: Led, root: Ctx<PiRoamPrincipal>): Promise<boolean> {
	const store = await root.get(CaptainStore, {});
	const crew = await crewOf(led, root);
	if (crew.some(({ state }) => state === "working")) return false;
	// A subagent of its own.
	if (((await summaryOf(led.session, root))?.busy ?? 0) > 0) return false;
	if ((await store.waiting({ captain: led.captain }, root)).length > 0) return false;
	if ((await store.tagsOf({ captain: led.captain }, root)).some(isOpen)) return false;
	const goals = (await store.goals.ofCrew.page({ crew: led.crew }, GOALS_SHOWN, root)).items;
	if (openIn(goals).proposed !== undefined) return false;
	/** Whether a session waits for a person's answer: its own list of requests, read as it. */
	const asksSomeone = (session: SessionId) =>
		host.root(
			async (own) =>
				(await (await own.get(SessionRequests, { session })).page({ closed: false, limit: 1 }, own)).rows.length >
				0,
			root,
			{ principal: { kind: "worker", session } },
		);
	for (const session of [led.session, ...crew.map(({ session }) => session)])
		if (await asksSomeone(session)) return false;
	return true;
}
