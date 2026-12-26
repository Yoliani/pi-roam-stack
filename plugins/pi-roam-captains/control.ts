// Acting on another session as the server (the sessions plugin's `SessionControl` or its transcript), its worker started if it is down.
// Reached while that worker starts, a reference may never come live, where the next one does at once: so each try has
// its time, and another follows. A send carries its request id, so one that did arrive is not placed twice.

import {
	type Contract,
	type Ctx,
	type ParamsOf,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import type { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";

/** How long each try may take, in ms: the later ones as long as a worker's start on a busy machine. */
const TRIES = [8_000, 20_000, 60_000];

/** Runs `act` on session `session`'s control; `act` must be safe to repeat. */
export const onSession = <T>(
	host: ServerRuntime["host"],
	session: SessionId,
	ctx: Ctx<PiRoamPrincipal>,
	act: (control: Reference<typeof SessionControl>, root: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> => withSession(host, SessionControl, { session }, ctx, act);

/** Runs `act` on `Type`'s object `params`, which a session's worker serves; `act` must be safe to repeat. */
export async function withSession<C extends Contract, T>(
	host: ServerRuntime["host"],
	Type: C,
	params: ParamsOf<C>,
	ctx: Ctx<PiRoamPrincipal>,
	act: (object: Reference<C>, root: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	for (const [index, time] of TRIES.entries()) {
		const deadline = AbortSignal.timeout(time);
		try {
			return await host.root(
				async (root) => act(await root.get(Type, params), root),
				withAbortSignal(deadline, ctx),
			);
		} catch (error) {
			if (!deadline.aborted || ctx.abortSignal?.aborted === true || index === TRIES.length - 1) throw error;
		}
	}
	throw new Error("unreachable: the last try answers or throws");
}
