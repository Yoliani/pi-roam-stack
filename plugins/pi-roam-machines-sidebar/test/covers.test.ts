// The contribution to Quiet look's registry as this plugin comes and goes, on a host without a page: a page test always
// has the plugin.
import assert from "node:assert/strict";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { coversActivity } from "../covers.ts";
import { Covered, look } from "./look.ts";

it("covers nothing once this plugin is gone, and Quiet look needs nothing of it", async () => {
	const errors: unknown[] = [];
	const host = createHost<PiRoamPrincipal>({ onError: (error) => errors.push(error) });
	try {
		const machines = { name: "edgardo.machines", facet: defineFacet((on) => void coversActivity(on)) };
		await host.load([look, machines], context);
		assert.equal((await host.registry(Covered, context)).value, true);
		await host.reload([look], context);
		assert.equal((await host.registry(Covered, context)).value, false);
		assert.deepEqual(errors, []);
	} finally {
		await host.close(context);
	}
});
