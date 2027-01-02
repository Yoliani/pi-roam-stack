// The captains' faces as another plugin's server code asks for them: by the contract's name and version alone, as the
// person it serves, on a real server.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	arr,
	BACKGROUND_CONTEXT as context,
	method,
	obj,
	PersonId,
	type PiRoamPrincipal,
	plugin,
	Server,
	str,
	Workspace,
	WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { person } from "@earendil-works/pi-roam/v1/testing";
import { faceUrl } from "../faces.ts";
import { eventually, type TestPi, testPi } from "./pi.ts";

/** Declared anew, as a plugin that may not import this one does. */
const Faces = plugin("edgardo.captains").remote("faces", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	methods: { of: method(obj({ captains: arr(WorkspaceId) }), arr(obj({ captain: WorkspaceId, image: str() }))) },
});

let pi: TestPi;
beforeEach(async () => {
	pi = await testPi();
});
afterEach(() => pi.close());

const make = async (name: string, face?: string) => {
	const captain = await pi.makeCaptain(name, { location: pi.at(), ...(face === undefined ? {} : { face }) });
	await eventually("its chat", async () => (await pi.summaryOf(captain))?.session);
	return captain;
};
const facesAs = (who: PersonId, ...captains: WorkspaceId[]) => {
	const principal = { kind: "person", person: who, name: "x" } as PiRoamPrincipal;
	return pi
		.server()
		.host.root(async (ctx) => (await ctx.get(Faces, {})).of({ captains }, ctx), context, { principal });
};
const named = (name: string, place: WorkspaceId, role: "viewer" | "participant" | "admin") =>
	person(pi.server(), { name, in: [place], role }, context);

it("answers each face as an image, in the order asked, and only the captains the person is let in on", async () => {
	const [web, data] = [await make("Web", "drawn:3"), await make("Data", "winkfold:doodles/side-eye")];
	const own = pi.owner.person;
	const answer = await facesAs(own, data, web, data);
	assert.deepEqual(answer, [
		{ captain: data, image: faceUrl("winkfold:doodles/side-eye", data) },
		{ captain: web, image: faceUrl("drawn:3", web) },
	]);
	assert.ok(answer.every(({ image }) => image.startsWith("data:image/svg+xml,")));
	const ben = await named("Ben", web, "viewer");
	assert.deepEqual(
		(await facesAs(ben.person, web, data)).map(({ captain }) => captain),
		[web],
	);
	await pi.asServer(async (ctx) => {
		const place = withTicks(await ctx.get(Workspace, { workspace: pi.root }), "move")!;
		await place.archiveWorkspace({ workspace: web, archived: true }, ctx);
	});
	assert.deepEqual(await facesAs(ben.person, web), []);
	await assert.rejects(facesAs(own, ...Array(101).fill(web)), /at most 100 captains/);
	await assert.rejects(
		pi.server().host.root(async (ctx) => (await ctx.get(Faces, {})).of({ captains: [web] }, ctx), context),
	);
});
