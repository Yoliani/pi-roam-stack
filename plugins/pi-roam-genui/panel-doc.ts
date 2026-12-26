// The panel's content, in the session's own store: it goes with the session, and a restart or another device finds it
// there. One per session; a new one takes the place of the last.

import type { FacetHost, JsonValue, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { admitBySessionAccess, defineDoc } from "@earendil-works/pi-roam/v1/worker";
import { type OpenHarness, SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { SessionPanel } from "./contract.ts";
import { genuiPlugin } from "./plugin.ts";

type Kept = { shown: { call: string; at: number; args: JsonValue } | null };

export const PanelDoc = defineDoc<Kept>({
	kind: genuiPlugin.id("panel"),
	version: 1,
	scope: "session",
	initial: () => ({ shown: null }),
	// Each content replaces the last one whole.
	checkpointWhen: () => true,
});

export function servePanel(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		SessionPanel,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			self.retryOn(harness);
			const kept = self.follow(harness, async (open: OpenHarness, observer, ctx) => {
				const observed = await open.durable.observeDoc(PanelDoc, observer, ctx);
				if (observed !== undefined) return observed;
				// Durable observes only a document that is there.
				await open.durable.commit(async (tx) => void (await tx.doc(PanelDoc)), ctx);
				return (await open.durable.observeDoc(PanelDoc, observer, ctx))!;
			});
			return { shown: () => self.derive([kept], ([value]) => (value as Kept | null)?.shown ?? null) };
		},
		{ admit: admitBySessionAccess(SessionPanel) },
	);
}
