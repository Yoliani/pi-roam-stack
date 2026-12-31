// Stands in for this repository's Captains plugin: by the same rule, on what a test made.
import { callerKeyOf, defineFacet, invalid, until } from "@earendil-works/pi-roam/v1";
import { ServerRuntime, SessionAccess, Things, workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { Captain, fakes, Steering, silence } from "./contract.ts";

export default defineFacet((host) => {
	workspaceServer(host, Captain, {});
	host.serve(Steering, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		return {
			among: ({ person, captains }, ctx) =>
				runtime.value.host.root(async (root) => {
					if (silence.guestsTestSilence) throw invalid("args", "captains: a test's silence");
					if (captains.length > 100) throw invalid("args", "captains: at most 100 at once");
					const things = await root.get(Things, {});
					const found = [];
					for (const captain of captains) {
						const fake = fakes().get(captain);
						if (fake === undefined || (fake.giver !== undefined && fake.giver !== person)) continue;
						const states = await things.archivedOf({ workspaces: [captain, fake.session] }, root);
						if (states.length < 2 || states.some(({ archived }) => archived)) continue;
						const callerKey = callerKeyOf({ kind: "person", person });
						const { answer } = await root.get(SessionAccess, { session: fake.session, callerKey });
						if ((await until(answer, () => true, root))?.ticks.includes("send") !== true) continue;
						const { session, name, about } = fake;
						found.push({ captain, session, name, about });
					}
					return found;
				}, ctx),
		};
	});
});
