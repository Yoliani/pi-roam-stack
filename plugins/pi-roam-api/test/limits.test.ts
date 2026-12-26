// A key's projects as a border: nothing beyond it is named, counted or reached, also not once a session moved across it.
// On a real Pi over HTTP, with projects inside others.

import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	epochNow,
	idOf,
	type SessionId,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation, AgentKind, SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { within } from "@earendil-works/pi-roam/v1/testing";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";
import type { KeyRow } from "../own.ts";
import { Refusal } from "../refusal.ts";
import { printOf } from "../routes.ts";
import { ApiStore } from "../store.ts";
import { asPerson, send, stop } from "../work.ts";
import { type Got, type TestPi, testPi } from "./pi.ts";

let pi: TestPi;
let model: ModelChoice;
let secret: WorkspaceId;
let child: WorkspaceId;
let grandchild: WorkspaceId;
let other: WorkspaceId;
let hidden: SessionId;
let full: string;

before(async () => {
	pi = await testPi();
	await pi.settings((settings, ctx) => settings.turn({ on: true }, ctx));
	model = await pi.model("Quick", ["Done."]);
	secret = await pi.project("SecretParent", model);
	child = await pi.project("Child", model, secret);
	grandchild = await pi.project("Grandchild", model, child);
	other = await pi.project("SecretOther", model);
	hidden = await pi.session("SecretSession", secret);
	full = (await pi.key()).key;
});
after(() => pi?.close());

const move = (session: SessionId, from: WorkspaceId, to: WorkspaceId) =>
	pi.as(pi.owner, async (ctx) => {
		const place = withTicks(await ctx.get(Workspace, { workspace: from }), "move")!;
		await place.moveWorkspace({ workspace: session, to }, ctx);
	});

const limited = () => pi.key({ projects: [child] });

/** `got` names nothing beyond the key's project. */
function keepsQuiet(got: Got) {
	const text = JSON.stringify(got.body);
	const beyond = { root: pi.root, secret, other, hidden };
	for (const [name, id] of Object.entries(beyond)) assert.ok(!text.includes(id), `names ${name}: ${text}`);
	assert.doesNotMatch(text, /Secret|Global|Root/);
	return got;
}

it("starts a project's path at the key's own project", async () => {
	const { key } = await limited();
	const { projects } = keepsQuiet(await pi.get(key, "/projects")).body;
	assert.deepEqual(
		projects.map(({ id, path }: { id: string; path: string[] }) => [id, path]),
		[
			[child, ["Child"]],
			[grandchild, ["Child", "Grandchild"]],
		],
	);
	const all = (await pi.get(full, "/projects")).body.projects;
	assert.deepEqual(all.find(({ id }: { id: string }) => id === child).path.slice(-2), ["SecretParent", "Child"]);
});

it("filters by a place beyond the key as by one that isn't there", async () => {
	const { key } = await limited();
	const session = await pi.session("Inner", grandchild);
	const nowhere = await pi.get(key, "/sessions?project=no-such-place");
	assert.deepEqual(nowhere.body, { sessions: [], more: false });
	for (const place of [secret, other, pi.root])
		assert.deepEqual((await pi.get(key, `/sessions?project=${place}`)).body, nowhere.body);
	for (const place of [child, grandchild])
		assert.ok(
			(await pi.get(key, `/sessions?project=${place}`)).body.sessions.some(
				(row: { id: string }) => row.id === session,
			),
		);
	assert.ok((await pi.get(full, `/sessions?project=${secret}`)).body.sessions.length >= 2);
});

it("names nothing beyond the key in any answer, nor in a refusal", async () => {
	const { key } = await limited();
	const session = await pi.session("Spoken to", child);
	// Another session's agent, from beyond the key, writes into this one.
	await pi.asServer(async (ctx) =>
		(await ctx.get(SessionControl, { session })).send(
			{ text: "Hello", author: { kind: "agent", session: hidden, name: "SecretSession" }, requestId: "a" },
			ctx,
		),
	);
	const sent = await pi.post(key, `/sessions/${session}/messages`, { text: "Hi" });
	await pi.get(key, `/sessions/${session}/messages/${sent.body.message}?wait=60`);
	const said = keepsQuiet(await pi.get(key, `/sessions/${session}/messages`)).body.messages;
	assert.equal(said.find((line: { from: string }) => line.from === "other_session").name, "");
	const open = (await pi.get(full, `/sessions/${session}/messages`)).body.messages;
	assert.equal(open.find((line: { from: string }) => line.from === "other_session").name, "SecretSession");
	for (const path of [
		"",
		"/projects",
		`/projects/${child}/machines`,
		`/projects/${child}/models`,
		"/sessions",
		`/sessions/${session}`,
	])
		assert.equal(keepsQuiet(await pi.get(key, path)).status, 200, path);
	// Pi's own words name what they like; a limited key gets none of them.
	const wrong = { project: child, model: { provider: model.provider, model: "no-such-model" } };
	const refused = keepsQuiet(await pi.post(key, "/sessions", wrong));
	assert.equal(refused.body.error.code, "not_allowed");
	assert.doesNotMatch(refused.body.error.message, /[0-9a-f]{8}-[0-9a-f]{4}/);
	const unknown = await pi.get(key, "/sessions/no-such-session");
	assert.deepEqual((await pi.get(key, `/sessions/${hidden}`)).body, unknown.body);
	const noProject = await pi.post(key, "/sessions", { project: "no-such-project" });
	for (const place of [secret, other, pi.root, hidden])
		assert.deepEqual((await pi.post(key, "/sessions", { project: place })).body, noProject.body);
});

it("answers a repeated start as the session's place allows now", async () => {
	const { key } = await limited();
	for (const body of [{ project: child }, { project: child, message: "Go" }]) {
		const id = `moved-away-${JSON.stringify(body).length}`;
		const first = await pi.post(key, "/sessions", body, id);
		assert.equal(first.status, 201);
		const { session } = first.body;
		await move(session, child, other);
		const again = await pi.post(key, "/sessions", body, id);
		assert.equal(again.status, 404, JSON.stringify(again.body));
		assert.deepEqual(again.body, (await pi.get(key, `/sessions/${session}`)).body);
		await move(session, other, child);
		assert.deepEqual((await pi.post(key, "/sessions", body, id)).body, first.body);
	}
});

it("sends a start's message that never arrived nowhere beyond the key", async () => {
	const { id: key, key: token } = await limited();
	const session = await pi.session("Moved", child);
	const asked = { project: child, message: "Go" };
	const request = "start-half-done";
	await pi.asServer(async (ctx) => {
		const store = await ctx.get(ApiStore, {});
		await store.ask({ key, request, print: printOf("start", asked) }, ctx);
		await store.made({ key, request, session }, ctx);
	});
	await move(session, child, other);
	assert.equal((await pi.post(token, "/sessions", asked, request)).status, 404);
	assert.deepEqual((await pi.get(full, `/sessions/${session}/messages`)).body.messages, []);
	await move(session, other, child);
	assert.equal((await pi.post(token, "/sessions", asked, request)).status, 201);
});

it("neither sends to nor stops a session that moved away, also when asked again", async () => {
	const { key } = await limited();
	const session = await pi.session("Leaving", child);
	const path = `/sessions/${session}/messages`;
	const first = await pi.post(key, path, { text: "Hi" }, "before-the-move");
	assert.equal(first.status, 202);
	await move(session, child, other);
	const gone = (await pi.get(key, `/sessions/${session}`)).body;
	assert.deepEqual((await pi.post(key, path, { text: "Hi" }, "before-the-move")).body, gone);
	assert.deepEqual((await pi.post(key, path, { text: "More" })).body, gone);
	assert.deepEqual((await pi.post(key, `/sessions/${session}/stop`)).body, gone);
	assert.deepEqual((await pi.get(key, `${path}/${first.body.message}`)).body, gone);
	// The last look is right before the act itself, for a session that moves while its worker starts.
	const row: KeyRow = {
		id: "k",
		name: "K",
		person: pi.owner.person,
		personName: "",
		send: true,
		start: true,
		projects: [child],
		madeAt: epochNow(),
		expiresAt: null,
		usedAt: null,
		revokedAt: null,
	};
	const visitor = { key: row, person: pi.owner };
	const { host } = pi.server;
	const refused = (act: Promise<unknown>) => assert.rejects(act, (error) => error instanceof Refusal);
	const input = { message: "m", text: "Hi" };
	await refused(asPerson(host, visitor, context, (ctx) => send(host, visitor, session, input, ctx)));
	await refused(asPerson(host, visitor, context, (ctx) => stop(host, visitor, session, ctx)));
});

it("tells the agent which key a message came with, and keeps the words and the name as they are", async () => {
	const { key } = await pi.key({ name: 'Night "<b>" run' });
	const { session, message } = (await pi.post(key, "/sessions", { project: child, message: "Sort them" })).body;
	await pi.get(key, `/sessions/${session}/messages/${message}?wait=60`);
	const entry = await pi.as(pi.owner, async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
		const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
		const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
		const conversation = (await until(agent.main, (main) => main !== null, within("main", ctx)))!;
		const feed = withTicks(await ctx.get(AgentConversation, { session, conversation }), "read")!;
		return ((await feed.entries({ limit: 10, order: "ascending" }, ctx)).items as EntryRecord[])[0]!;
	});
	const sender = JSON.stringify(entry.model?.[0]?.content[0]);
	assert.match(sender, /through a script with the API key/);
	assert.match(sender, /Night/);
	assert.ok(!sender.includes("<b>"), sender);
	const [line] = (await pi.get(key, `/sessions/${session}/messages`)).body.messages;
	assert.deepEqual([line.name, line.text], [pi.owner.name, "Sort them"]);
	assert.equal((await pi.get(key, `/sessions/${session}`)).body.name, "Sort them");
});
