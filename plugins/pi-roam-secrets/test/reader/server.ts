// `../../contract.server.ts` stands for the plugin's own copy of it (`test/pi.ts` makes the copy).
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { secretsReader } from "../../contract.server.ts";
import { Asks } from "./contract.ts";

export default defineFacet((host, self) => {
	const keys = secretsReader(self);
	host.serve(Asks, () => ({
		read: async (wish, ctx) => (await keys.read(wish, ctx)) ?? null,
		request: (wish, ctx) => keys.request(wish, ctx),
	}));
});
