// What version 0.1.0 stored, opened by this one: every guest and seat stays, and none may write to a captain.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	arr,
	bool,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Facet,
	GroupId,
	type Host,
	int,
	method,
	nul,
	nullable,
	obj,
	oneOf,
	openStore,
	PersonId,
	type PiRoamPrincipal,
	Server,
	SessionId,
	type Static,
	sqliteBackend,
	str,
	ThingId,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { guestsPlugin } from "../plugin.ts";
import { Stored } from "../server/desk.ts";
import { State } from "../state.ts";

/** Version 1 of the state, as 0.1.0 has it. Never change it. */
const StateV1 = obj({
	guests: arr(
		obj({
			guest: ThingId,
			name: str(),
			about: str(),
			face: str(),
			may: obj({ along: bool(), agents: bool(), chats: bool(), start: bool(), inbox: bool() }),
			hook: str(),
			hash: str(),
			address: str(),
			wakes: arr(int()),
			access: nullable(obj({ person: PersonId, group: GroupId, place: WorkspaceId })),
		}),
	),
	seats: arr(
		obj({
			guest: ThingId,
			chat: SessionId,
			on: bool(),
			pass: str(),
			seen: int(),
			state: oneOf("calling", "working", "answered", "failed"),
			// biome-ignore format: as it was
			why: oneOf("none", "own", "cut", "noHook", "private", "network", "key", "gone", "busy", "status", "limit", "loop", "noAddress", "noDoor", "elsewhere", "noKey", "wrongKey", "noVisit", "skipped"),
			at: int(),
			wake: str(),
			turn: int(),
			said: int(),
			asked: bool(),
			streak: int(),
		}),
	),
	port: int(),
});
type StateV1 = Static<typeof StateV1>;

const OldStored = guestsPlugin.document("guests", {
	version: 1,
	keyed: true,
	persist: true,
	schema: StateV1,
	initial: (): StateV1 => ({ guests: [], seats: [], port: 8807 }),
	checkpointWhen: (_state, _ops, { deltasSinceBase }) => deltasSinceBase >= 64,
});
// Under the desk's own name, so that its document is the same one.
const OldDesk = guestsPlugin.local("desk", { version: 1, params: {}, members: { put: method(StateV1, nul()) } });
const oldFacet = defineFacet((host) => {
	host.serve(OldDesk, (_params, self) => {
		const documents = self.document(OldStored);
		return {
			put: async (state, ctx) => {
				await documents.change("all", (draft) => void Object.assign(draft, state), ctx);
				return null;
			},
		};
	});
});
const NewDesk = guestsPlugin.local("desk", {
	version: 2,
	params: {},
	members: { known: State, move: method(obj({ port: int() }), nul()) },
});
const newFacet = defineFacet((host) => {
	host.serve(NewDesk, (_params, self) => {
		const documents = self.document(Stored);
		return {
			known: documents.at("all"),
			move: async ({ port }, ctx) => {
				await documents.change("all", (draft) => void Object.assign(draft, { port }), ctx);
				return null;
			},
		};
	});
});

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
		await host.load([{ name: "guests", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}

it("opens what 0.1.0 stored, and stores it as its own from then on", async () => {
	// Ids of the test's own.
	const old = {
		guests: [
			{
				guest: "grace",
				name: "Grace",
				about: "knows our numbers",
				face: "",
				may: { along: true, agents: false, chats: true, start: false, inbox: false },
				hook: "token",
				hash: "fingerprint",
				address: "https://door.example.com",
				wakes: [1_000, 2_000],
				access: { person: "p", group: "g", place: "w" },
			},
		],
		seats: [
			{
				...{ guest: "grace", chat: "chat", on: true, pass: "pass", seen: 7, state: "working", why: "none" },
				...{ at: 3_000, wake: "", turn: 2, said: 1, asked: false, streak: 1 },
			},
		],
		port: 9_000,
	} as unknown as StateV1;
	const folder = await mkdtemp(join(tmpdir(), "guests-stored-"));
	const path = join(folder, "store.db");
	const expected = {
		...old,
		guests: old.guests.map((guest) => ({ ...guest, writes: false, lifters: [] })),
		picks: [],
	};
	try {
		await on(path, oldFacet, async (host) => {
			await (await host.get(OldDesk, {}, context)).put(old, context);
		});
		await on(path, newFacet, async (host) => {
			const desk = await host.get(NewDesk, {}, context);
			assert.deepEqual(desk.known.value, expected);
			await desk.move({ port: 9_001 }, context);
		});
		await on(path, newFacet, async (host) => {
			const desk = await host.get(NewDesk, {}, context);
			assert.deepEqual(desk.known.value, { ...expected, port: 9_001 });
		});
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});
