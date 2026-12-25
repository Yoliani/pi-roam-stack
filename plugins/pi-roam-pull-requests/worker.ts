// On a session's worker: when one of its agents opens a pull request, it is linked to the session, so it stays the
// session's after the branch changes and also when the agent worked in another folder.

import { contribute, defineFacet, reportError } from "@earendil-works/pi-roam/v1";
import { chord, hook, ToolTask, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { PullsMade } from "./contract.ts";
import { madeBy } from "./made.ts";
import { pullsPlugin } from "./plugin.ts";

export default defineFacet((host) => {
	contribute(host, pullsPlugin.id("made"), (self) => {
		const session = self.registry(WorkerRuntime).value.session;
		self.contribute(HarnessPlugins, [
			{
				name: pullsPlugin.id("made"),
				hooks: [
					hook(ToolTask, {
						afterTool: async (call, result, _api, context) => {
							const ref = madeBy(call, result);
							if (ref === undefined) return undefined;
							try {
								await chord(async (ctx) => (await ctx.get(PullsMade, { session })).made({ ref }, ctx), context);
							} catch (error) {
								// The agent's call went well: a link not kept never fails it.
								reportError("pulls: a pull request was not linked to its session", error, context);
							}
							return undefined;
						},
					}),
				],
			},
		]);
	});
});
