// `HarnessNow` on a session's worker: kept in the session's own store, so it is there again after a restart, before the
// harness is.

import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { admitBySessionAccess, defineDoc } from "@earendil-works/pi-roam/v1/worker";
import { type OpenHarness, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { harnessesPlugin } from "../plugin.ts";
import { HarnessNow, NOTHING, type Now } from "./now.ts";

/**
 * `now`: what shows; `spent`: what each harness's session here had cost when it was last read, in dollars; `own`: the
 * model and effort each had by itself, to go back to.
 */
export const NowDoc = defineDoc<{
	now: Now;
	spent: { [harness: string]: number };
	own: { [harness: string]: { model: string; effort: string } };
}>({
	kind: harnessesPlugin.id("now"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({ now: NOTHING, spent: {}, own: {} }),
	checkpointWhen: () => true,
});

export function serveNow(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		HarnessNow,
		({ conversation }, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			self.retryOn(harness);
			const id = conversationId(conversation);
			const followed = self.follow(harness, async (open: OpenHarness, observer, ctx) => {
				const observed = await open.durable.observeDoc(NowDoc, id, observer, ctx);
				if (observed !== undefined) return observed;
				// Durable observes only a document that is there.
				await open.durable.commit(async (tx) => void (await tx.doc(NowDoc, id)), ctx);
				return (await open.durable.observeDoc(NowDoc, id, observer, ctx))!;
			});
			return {
				now: () => self.derive([followed], ([kept]) => (kept as { now: Now } | null)?.now ?? NOTHING),
			};
		},
		{ admit: admitBySessionAccess(HarnessNow) },
	);
}
