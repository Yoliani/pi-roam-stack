// Whose words direct a captain, as another plugin's server code asks it: by the contract's name and version alone, on a
// real server.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	arr,
	BACKGROUND_CONTEXT as context,
	method,
	obj,
	PersonId,
	plugin,
	SessionId,
	str,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { person } from "@earendil-works/pi-roam/v1/testing";
import { CaptainStore } from "../store.ts";
import { eventually, onCrew, type TestPi, testPi } from "./pi.ts";

/** Declared anew, as a plugin that may not import this one does. */
const Steering = plugin("edgardo.captains").local("steering", {
	version: 1,
	params: {},
	members: {
		among: method(
			obj({ person: PersonId, captains: arr(WorkspaceId) }),
			arr(obj({ captain: WorkspaceId, session: SessionId, name: str(), about: str() })),
		),
	},
});

let pi: TestPi;
beforeEach(async () => {
	pi = await testPi();
});
afterEach(() => pi.close());

const make = async (name: string) => {
	const captain = await pi.makeCaptain(name, { location: pi.at() });
	const chat = await eventually("its chat", async () => (await pi.summaryOf(captain))?.session);
	return { captain, chat };
};
const among = (who: PersonId, ...captains: WorkspaceId[]) =>
	pi.asServer(async (ctx) => (await ctx.get(Steering, {})).among({ person: who, captains }, ctx));
const names = async (who: PersonId, ...captains: WorkspaceId[]) =>
	(await among(who, ...captains)).map(({ name }) => name);
const named = (name: string, place: WorkspaceId, role: "viewer" | "participant" | "admin") =>
	person(pi.server(), { name, in: [place], role }, context);
const archive = (parent: WorkspaceId, workspace: WorkspaceId, archived: boolean) =>
	pi.asServer(async (ctx) => {
		const place = withTicks(await ctx.get(Workspace, { workspace: parent }), "move")!;
		await place.archiveWorkspace({ workspace, archived }, ctx);
	});

it("answers the captains whose chat a person may write in, by their names now, in the order asked", async () => {
	const [web, data] = [await make("Web"), await make("Data")];
	const own = pi.owner.person;
	await pi.asServer(async (ctx) => {
		await (await ctx.get(CaptainStore, {})).setAbout({ captain: web.captain, about: "The shop" }, ctx);
		await withTicks(await ctx.get(Workspace, { workspace: web.captain }), "rename")!.setName({ name: "Shop" }, ctx);
	});
	assert.deepEqual(await among(own, data.captain, web.captain, data.captain), [
		{ captain: data.captain, session: data.chat, name: "Data", about: "" },
		{ captain: web.captain, session: web.chat, name: "Shop", about: "The shop" },
	]);
	const cleo = await named("Cleo", web.captain, "participant");
	assert.deepEqual(await names(cleo.person, web.captain, data.captain), ["Shop"]);
	// A Viewer reads its chat and has no Send there.
	const ben = await named("Ben", web.captain, "viewer");
	assert.deepEqual(await names(ben.person, web.captain, data.captain), []);
	await assert.rejects(among(own, ...Array(101).fill(web.captain)), /at most 100 captains/);
});

it("answers a captain with access only for the person who gave it, not for another Admin, until it ends", async () => {
	const { captain } = await make("Web");
	const rita = await named("Rita", pi.root, "admin");
	assert.deepEqual(await names(rita.person, captain), ["Web"], "without access she directs it");
	await onCrew(pi, pi.owner, captain, (crew, ctx) =>
		withTicks(crew, "edit")!.giveAccess({ wish: { role: "editor", places: [pi.root] } }, ctx),
	);
	assert.deepEqual(await names(rita.person, captain), []);
	assert.deepEqual(await names(pi.owner.person, captain), ["Web"]);
	await onCrew(pi, pi.owner, captain, (crew, ctx) => withTicks(crew, "edit")!.endAccess({}, ctx));
	assert.deepEqual(await names(rita.person, captain), ["Web"]);
});

it("leaves out a captain that is archived, gone or without its chat, and answers the others", async () => {
	const [web, data] = [await make("Web"), await make("Data")];
	const ask = () => names(pi.owner.person, web.captain, pi.root, data.captain);
	assert.deepEqual(await ask(), ["Web", "Data"], "a place that is no captain is none");
	await archive(pi.root, web.captain, true);
	assert.deepEqual(await ask(), ["Data"]);
	await archive(pi.root, web.captain, false);
	assert.deepEqual(await ask(), ["Web", "Data"]);
	await archive(web.captain, web.chat, true);
	assert.deepEqual(await ask(), ["Data"], "its chat is archived");
	await archive(web.captain, web.chat, false);
	// As while it is made, before it has one.
	await pi.asServer(async (ctx) => {
		const store = await ctx.get(CaptainStore, {});
		const { files } = (await store.of({ captain: web.captain }, ctx))!;
		await store.setMade({ captain: web.captain, session: "" as SessionId, files: files! }, ctx);
	});
	assert.deepEqual(await ask(), ["Data"], "it has no chat");
});
