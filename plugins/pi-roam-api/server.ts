// The server: the keys and switches, the owners' object over them, and the API's routes.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { PersonsRemoved } from "@earendil-works/pi-roam/v1/server";
import { apiPlugin } from "./plugin.ts";
import { serveRoutes } from "./routes.ts";
import { serveSettings } from "./settings.ts";
import { ApiStore, serveStore } from "./store.ts";

export default defineFacet((host) => {
	serveStore(host);
	serveSettings(host);
	serveRoutes(host);
	contribute(host, apiPlugin.id("forget"), (self) => {
		const store = self.get(ApiStore, {});
		self.contribute(
			PersonsRemoved,
			async (persons, ctx) => void (await store.forget({ persons: [...persons] }, ctx)),
		);
	});
});
