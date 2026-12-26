// The API over HTTP on a real Pi, as a script uses it: what it answers, what it starts and sends, and that a repeat acts
// once. The cases share the server; each has its own project, sessions and key.

import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { until } from "@earendil-works/pi-roam/v1";
import { callAnswer, within } from "@earendil-works/pi-roam/v1/testing";
import { API_PATH } from "../own.ts";
import { type TestPi, testPi } from "./pi.ts";

let pi: TestPi;
before(async () => {
	pi = await testPi();
	await pi.settings((settings, ctx) => settings.turn({ on: true }, ctx));
});
after(() => pi?.close());

/** A project whose sessions answer with `script`, and a key for everything. */
async function world(name: string, script: string[] = ["Done."]) {
	const model = await pi.model(name, script);
	return { model, project: await pi.project(name, model), key: (await pi.key()).key };
}

it("says what a key may do", async () => {
	const { key } = await pi.key({ name: "Reader", send: false, start: false });
	const { status, body } = await pi.get(key, "");
	assert.equal(status, 200);
	assert.deepEqual(body.key, { name: "Reader", may: ["read"] });
	assert.equal(body.projects, "all");
	assert.equal(body.expiresAt, null);
	assert.equal(body.for, pi.owner.name);
});

it("lists projects, a project's sessions, machines and models", async () => {
	const { key, project, model } = await world("Lists");
	const session = await pi.session("First", project);
	const { projects } = (await pi.get(key, "/projects")).body;
	assert.equal(projects.find(({ id }: { id: string }) => id === project).name, "Lists");
	const { sessions, more } = (await pi.get(key, `/sessions?project=${project}`)).body;
	assert.equal(more, false);
	assert.equal(sessions.length, 1);
	const [{ id, name, project: at, state }] = sessions;
	assert.deepEqual(
		{ id, name, at, state },
		{ id: session, name: "First", at: { id: project, name: "Lists" }, state: "idle" },
	);
	assert.deepEqual((await pi.get(key, `/sessions?project=${project}&state=working`)).body.sessions, []);
	const { machines } = (await pi.get(key, `/projects/${project}/machines`)).body;
	assert.equal(machines.length, 1);
	assert.equal(machines[0].status, "ready");
	const { models } = (await pi.get(key, `/projects/${project}/models`)).body;
	const mine = models.filter(({ provider }: { provider: string }) => provider === model.provider);
	assert.ok(mine.some((row: { model: string }) => row.model === model.model));
});

it("starts a session with a message, waits for its answer and reads the transcript", async () => {
	const { key, project } = await world("Start", ["Four."]);
	const made = await pi.post(key, "/sessions", { project, message: "What is two and two?" });
	assert.equal(made.status, 201, JSON.stringify(made.body));
	const { session, message } = made.body;
	const got = (await pi.get(key, `/sessions/${session}/messages/${message}?wait=60`)).body;
	assert.equal(got.state, "answered");
	assert.equal(got.answer, "Four.");
	const { messages, before } = (await pi.get(key, `/sessions/${session}/messages`)).body;
	assert.equal(before, null);
	assert.deepEqual(
		messages.map((line: { from: string; text: string }) => [line.from, line.text]),
		[
			["person", "What is two and two?"],
			["agent", "Four."],
		],
	);
	assert.equal(messages[0].name, pi.owner.name);
	const stands = (await pi.get(key, `/sessions/${session}`)).body;
	assert.equal(stands.project.id, project);
	assert.equal(stands.id, session);
});

it("names a session by its first message, or as asked", async () => {
	const { key, project } = await world("Names");
	const { session } = (await pi.post(key, "/sessions", { project, name: "Nightly" })).body;
	assert.equal((await pi.get(key, `/sessions/${session}`)).body.name, "Nightly");
	const said = (await pi.post(key, "/sessions", { project, message: "Sort the shelves" })).body;
	await pi.get(key, `/sessions/${said.session}/messages/${said.message}?wait=60`);
	assert.equal((await pi.get(key, `/sessions/${said.session}`)).body.name, "Sort the shelves");
});

it("starts a session once for one id, also for two requests at once", async () => {
	const { key, project } = await world("Once");
	const ask = () => pi.post(key, "/sessions", { project, message: "Go" }, "the-same-start");
	const [first, second] = await Promise.all([ask(), ask()]);
	assert.equal(first.status, 201);
	assert.deepEqual(second.body, first.body);
	assert.deepEqual((await ask()).body, first.body);
	const { sessions } = (await pi.get(key, `/sessions?project=${project}`)).body;
	assert.equal(sessions.length, 1);
	const { session, message } = first.body;
	await pi.get(key, `/sessions/${session}/messages/${message}?wait=60`);
	const { messages } = (await pi.get(key, `/sessions/${session}/messages`)).body;
	assert.equal(messages.filter((line: { from: string }) => line.from === "person").length, 1);
	const other = await pi.post(key, "/sessions", { project, message: "Go on" }, "the-same-start");
	assert.equal(other.status, 409);
	assert.equal(other.body.error.code, "request_id_used");
});

it("forgets a start that made nothing, so its id can be used again", async () => {
	const { key, project, model } = await world("Again");
	const wrong = { project, model: { provider: model.provider, model: "no-such-model" } };
	const refused = await pi.post(key, "/sessions", wrong, "start-that-fails");
	assert.equal(refused.status, 403, JSON.stringify(refused.body));
	assert.equal((await pi.post(key, "/sessions", { project }, "start-that-fails")).status, 201);
});

it("sends a message once for one id, and tells messages apart", async () => {
	const { key, project } = await world("Send", ["One.", "Two."]);
	const session = await pi.session("Talk", project);
	const path = `/sessions/${session}/messages`;
	const send = (text: string, id: string) => pi.post(key, path, { text }, id);
	const first = await send("First?", "message-1");
	assert.equal(first.status, 202, JSON.stringify(first.body));
	assert.deepEqual((await send("First?", "message-1")).body, first.body);
	const answer = async ({ body }: { body: { message: string } }) =>
		(await pi.get(key, `${path}/${body.message}?wait=60`)).body.answer;
	assert.equal(await answer(first), "One.");
	assert.equal(await answer(await send("Second?", "message-2")), "Two.");
	assert.equal(await answer(first), "One.");
	assert.equal((await send("Other words", "message-1")).status, 409);
	const { messages } = (await pi.get(key, path)).body;
	assert.deepEqual(
		messages.map((line: { text: string }) => line.text),
		["First?", "One.", "Second?", "Two."],
	);
	const page = (await pi.get(key, `${path}?limit=1`)).body;
	assert.deepEqual(
		page.messages.map((line: { text: string }) => line.text),
		["Two."],
	);
	assert.equal((await pi.get(key, `${path}?limit=1&before=${page.before}`)).body.messages[0].text, "Second?");
});

it("says a message works, queues the next, and stops the run", async () => {
	const { key, project } = await world("Stop", [callAnswer("bash", { command: "sleep 600" }), "Late."]);
	const { session, message } = (await pi.post(key, "/sessions", { project, message: "Sleep" })).body;
	const path = `/sessions/${session}`;
	assert.equal((await pi.get(key, `${path}/messages/${message}?wait=2`)).body.state, "working");
	const queued = (await pi.post(key, `${path}/messages`, { text: "And then" })).body.message;
	assert.equal((await pi.get(key, `${path}/messages/${queued}`)).body.state, "queued");
	assert.deepEqual((await pi.post(key, `${path}/stop`)).body, { stopped: true });
	assert.equal((await pi.get(key, `${path}/messages/${message}?wait=60`)).body.state, "stopped");
	// Pi keeps what waits through a stop, for the session's next run.
	assert.equal((await pi.get(key, `${path}/messages/${queued}?wait=1`)).body.state, "queued");
});

it("answers a stop of a session at rest with false", async () => {
	const { key, project } = await world("Rest");
	const session = await pi.session("Rest", project);
	assert.deepEqual((await pi.post(key, `/sessions/${session}/stop`)).body, { stopped: false });
});

it("says why a run failed", async () => {
	const { key } = await world("Fails");
	const bare = await pi.project("Bare", null);
	const { session, message } = (await pi.post(key, "/sessions", { project: bare, message: "Hello?" })).body;
	const got = (await pi.get(key, `/sessions/${session}/messages/${message}?wait=60`)).body;
	assert.deepEqual({ state: got.state, reason: got.reason }, { state: "failed", reason: "no_model" });
});

it("writes down when a key was used", async () => {
	const { id, key } = await pi.key({ name: "Used" });
	const usedAt = () =>
		pi.settings(async (settings, ctx) => {
			const keys = await until(settings.keys, (rows) => rows.some((row) => row.id === id), within("the key", ctx));
			return keys.find((row) => row.id === id)!.usedAt;
		});
	assert.equal(await usedAt(), null);
	await pi.get(key, "/projects");
	assert.ok(Date.now() - ((await usedAt()) ?? 0) < 60_000);
});

it("answers bad input with what is wrong and where, never with what was sent", async () => {
	const { key, project } = await world("Input");
	const wrong = async (path: string, body: object) => {
		const { status, body: said } = await pi.post(key, path, body);
		assert.equal(status, 400, JSON.stringify(said));
		assert.ok(!JSON.stringify(said).includes("hush"), JSON.stringify(said));
	};
	await wrong("/sessions", { project, message: { hush: "hush" } });
	await wrong("/sessions", { project: 7, message: "hush" });
	await wrong("/sessions", { message: "hush" });
	assert.equal((await pi.get(key, "/sessions?limit=0")).status, 400);
	assert.equal((await pi.get(key, "/sessions?state=hush")).status, 400);
	const headers = { authorization: `Bearer ${key}` };
	const noId = await pi.raw("POST", `${API_PATH}/sessions`, headers, JSON.stringify({ project }));
	assert.equal(noId.status, 400);
	assert.match(noId.body.error.message, /Idempotency-Key/);
	const noJson = await pi.raw("POST", `${API_PATH}/sessions`, { ...headers, "idempotency-key": "no-json-1" }, "{hush");
	assert.equal(noJson.status, 400);
	assert.ok(!JSON.stringify(noJson.body).includes("hush"));
	assert.equal((await pi.post(key, "/sessions", { project, message: "x".repeat(300_000) })).status, 413);
});
