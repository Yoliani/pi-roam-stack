// What outlives a moment: keys and what they asked for across a restart, a start whose end nobody knows, and a message
// far back in a long run. Its own server, as it restarts.

import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { printOf } from "../routes.ts";
import { ApiStore } from "../store.ts";
import { type TestPi, testPi } from "./pi.ts";

let pi: TestPi;
before(async () => {
	pi = await testPi();
});
after(() => pi?.close());

it("is off until an owner turns it on, and stays as it was over a restart", async () => {
	const { key } = await pi.key();
	assert.equal((await pi.get(key, "")).status, 404);
	await pi.settings((settings, ctx) => settings.turn({ on: true }, ctx));
	assert.equal((await pi.get(key, "")).status, 200);
	const project = await pi.project("Kept", await pi.model("Kept", ["Done."]));
	const ask = () => pi.post(key, "/sessions", { project, message: "Go" }, "start-before-restart");
	const { body } = await ask();
	await pi.restart();
	assert.deepEqual((await ask()).body, body);
	assert.equal((await pi.get(key, `/sessions?project=${project}`)).body.sessions.length, 1);
});

it("never starts again what may have started already", async () => {
	const { id, key } = await pi.key();
	const project = await pi.project("Cut", await pi.model("Cut", ["Done."]));
	// As a server that died between writing down the start and what it made.
	const asked = { key: id, request: "cut-off-start", print: printOf("start", { project }) };
	await pi.asServer(async (ctx) => (await ctx.get(ApiStore, {})).ask(asked, ctx));
	const got = await pi.post(key, "/sessions", { project }, asked.request);
	assert.equal(got.status, 409);
	assert.equal(got.body.error.code, "start_unknown");
	assert.deepEqual((await pi.get(key, `/sessions?project=${project}`)).body.sessions, []);
});

it("finds the answer to a message a long run pushed far back", async () => {
	const { key } = await pi.key();
	const calls = Array.from({ length: 60 }, () => callAnswer("bash", { command: "true" }));
	const project = await pi.project("Long", await pi.model("Long", [...calls, "At last."]));
	const { session, message } = (await pi.post(key, "/sessions", { project, message: "Work" })).body;
	const path = `/sessions/${session}/messages`;
	assert.equal((await pi.get(key, `${path}/${message}?wait=60`)).body.answer, "At last.");
	// A new view starts at the newest entries, past the message.
	assert.equal((await pi.get(key, `${path}/${message}`)).body.answer, "At last.");
	assert.equal((await pi.get(key, `${path}/${"0".repeat(32)}`)).status, 404);
	const newest = (await pi.get(key, `${path}?limit=2`)).body.messages;
	assert.equal(newest.at(-1).text, "At last.");
	assert.equal(newest.at(-1).final, true);
});
