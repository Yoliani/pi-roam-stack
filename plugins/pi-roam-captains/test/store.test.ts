// The captains' store opened as the version before wrote it.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	type Host,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	Server,
	SessionId,
	sqliteBackend,
	str,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { CrewId, CrewKind } from "../contract.ts";
import { captainsPlugin } from "../plugin.ts";
import { CaptainStore, CaptainsV2, serveStore } from "../store.ts";

// Under the store's own name, so its table is the same one.
const OldStore = captainsPlugin.local("store", {
	version: 1,
	params: {},
	members: { put: method(obj({ captain: WorkspaceId, crew: CrewId, session: SessionId, face: str() })) },
});

const oldFacet = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const captains = self.table(CaptainsV2);
		return {
			put: (row, ctx) =>
				self.tx(async (tx) => {
					tx.put(captains, { ...row, name: "Web", purpose: "", files: null, greeted: true, about: "Forms" });
					return null;
				}, ctx),
		};
	});
});

/** Runs `work` on a host with `facet` over the store file at `path`. */
async function on(path: string, facet: Facet<PiRoamPrincipal>, work: (host: Host<PiRoamPrincipal>) => Promise<void>) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: "captains", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}

it("opens the captains version 2 wrote, each with the limit of four", async () => {
	const folder = await mkdtemp(join(tmpdir(), "captains-store-"));
	const path = join(folder, "store.db");
	const old = {
		captain: ids.workspace("w1"),
		crew: ids.thing("t1", CrewKind),
		session: ids.session("s1"),
		face: "drawn:3",
	};
	try {
		await on(path, oldFacet, async (host) => {
			await (await host.get(OldStore, {}, context)).put(old, context);
		});
		await on(path, defineFacet(serveStore), async (host) => {
			const store = await host.get(CaptainStore, {}, context);
			const kept = { ...old, name: "Web", purpose: "", files: null, greeted: true, about: "Forms" };
			assert.deepEqual(await store.of({ captain: old.captain }, context), { ...kept, crewLimit: 4 });
			assert.deepEqual(await store.startedOf({ sessions: [old.session] }, context), []);
			await store.setLimit({ crew: old.crew, limit: 9 }, context);
			assert.equal((await store.of({ captain: old.captain }, context))?.crewLimit, 9);
		});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});
