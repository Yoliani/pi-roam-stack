// `HarnessNow` on a session's worker: kept in the session's own store, so it is there again after a restart, before the
// harness is.

import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { admitBySessionAccess, defineDoc } from "@earendil-works/pi-roam/v1/worker";
import { type OpenHarness, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { harnessesPlugin } from "../plugin.ts";
import { HarnessNow, NOTHING, type Now, type OldNow } from "./now.ts";

/**
 * `now`: what shows; `spent`: what each harness's session here had cost when it was last read, in dollars; `own`: the
 * model, effort and speed each had by itself, to go back to.
 */
type Kept = {
	now: Now;
	spent: { [harness: string]: number };
	own: { [harness: string]: { model: string; effort: string; speed: string } };
};
export const NowDoc = defineDoc<Kept>({
	kind: harnessesPlugin.id("now"),
	version: 3,
	// Version 1 knew no speeds, and not what the harness works with; version 2 not how much it may.
	migrate: (old) => {
		const { now, spent, own } = old as unknown as {
			readonly now: OldNow;
			readonly spent: Kept["spent"];
			readonly own: { readonly [harness: string]: { model: string; effort: string; speed?: string } };
		};
		return {
			now: { ...NOTHING, ...now },
			spent,
			own: Object.fromEntries(
				Object.entries(own).map(([harness, one]) => [harness, { ...one, speed: one.speed ?? "" }]),
			),
		};
	},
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
