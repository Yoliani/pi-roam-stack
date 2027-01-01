// What a council's row says in every list (the things layer's row facts), so the sidebar shows it with the list it holds
// anyway and reads no council: whether it discusses now, and when its newest outcome was finished. Published when a
// question gets under way, when it ends and when a discussion is removed, and at the start for every council.

import { type Context, type Reference, reportError, type Static } from "@earendil-works/pi-roam/v1";
import { setRowFacts, type Things } from "@earendil-works/pi-roam/v1/server";
import { type CouncilId, CouncilKind, type CouncilSummary } from "./contract.ts";
import type { CouncilStore } from "./store.ts";

/**
 * Publishes `council`'s row as its discussions stand. One at a time for each council, each reading them at its turn, so
 * the last one shows the newest. It never rejects; a caller needn't wait.
 */
export function councilFacts(store: Reference<typeof CouncilStore>, things: Reference<typeof Things>) {
	const turns = new Map<CouncilId, Promise<void>>();
	const publish = async (council: CouncilId, context: Context): Promise<void> => {
		try {
			// None: the council is archived or gone, and no list shows it.
			const [now] = await things.factsOf({ rows: [council] }, context);
			if (now === undefined) return;
			const rows = await store.rows({ council }, context);
			const attention = rows.some(({ state }) => state === "running") ? "working" : "none";
			const answeredAt = await store.answered({ council }, context);
			const shown = (now.summary as Static<typeof CouncilSummary.schema> | null)?.answeredAt ?? 0;
			if (now.attention === attention && shown === answeredAt) return;
			await setRowFacts(things, CouncilKind, { row: council, attention, summary: { answeredAt } }, context);
		} catch (error) {
			if (context.abortSignal?.aborted !== true)
				reportError(`council: ${council} was not shown as it stands`, error, context);
		}
	};
	return (council: CouncilId, context: Context): Promise<void> => {
		const run = (turns.get(council) ?? Promise.resolve()).then(() => publish(council, context));
		turns.set(council, run);
		void run.then(() => {
			if (turns.get(council) === run) turns.delete(council);
		});
		return run;
	};
}
