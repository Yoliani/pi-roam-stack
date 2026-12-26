// Reaching an object that a session's worker serves, as the server: the worker is started if it is down. Held while that
// worker starts, a reference may never come live where the next one does at once, so each try has its time. What is done
// must be safe to repeat: a send carries its request id, so one that arrived is not placed twice. Adapted from this
// repository's Captains plugin.

import {
	type Context,
	type Contract,
	type Ctx,
	type ParamsOf,
	type PiRoamPrincipal,
	type Reference,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import type { ServerRuntime } from "@earendil-works/pi-roam/v1/server";

/** How long each try may take, in ms. */
const TRIES = [8_000, 20_000, 60_000];

/** Runs `act` on `Type`'s object `params`. */
export async function onWorker<C extends Contract, T>(
	host: ServerRuntime["host"],
	Type: C,
	params: ParamsOf<C>,
	context: Context,
	act: (object: Reference<C>, root: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	for (const [index, time] of TRIES.entries()) {
		const deadline = AbortSignal.timeout(time);
		try {
			return await host.root(
				async (root) => act(await root.get(Type, params), root),
				withAbortSignal(deadline, context),
			);
		} catch (error) {
			if (!deadline.aborted || context.abortSignal?.aborted === true || index === TRIES.length - 1) throw error;
		}
	}
	throw new Error("unreachable: the last try answers or throws");
}
