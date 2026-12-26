// The command-line client against a real Pi, run as a shell runs it: what it prints, its exit codes, and that it sends
// a key in clear text nowhere but to this device.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { type TestPi, testPi } from "./pi.ts";

const CLI = fileURLToPath(new URL("../cli/pi-roam-api.mjs", import.meta.url));

let pi: TestPi;
let key: string;
let project: WorkspaceId;
before(async () => {
	pi = await testPi();
	await pi.settings((settings, ctx) => settings.turn({ on: true }, ctx));
	key = (await pi.key()).key;
	project = await pi.project("Web shop", await pi.model("Quick", ["Four.", "Five."]));
});
after(() => pi?.close());

type Ran = { readonly code: number; readonly out: string; readonly err: string };

const run = (args: readonly string[], env: Record<string, string> = {}, input = ""): Promise<Ran> =>
	new Promise((resolve) => {
		const all = { PI_ROAM_URL: `http://127.0.0.1:${pi.server.port}`, PI_ROAM_API_KEY: key, ...env };
		const child = execFile(process.execPath, [CLI, ...args], { env: all }, (error, out, err) =>
			resolve({ code: error === null ? 0 : Number(error.code), out, err }),
		);
		child.stdin?.end(input);
	});

const json = ({ code, out, err }: Ran) => {
	assert.equal(code, 0, err);
	return JSON.parse(out);
};

it("starts a session in a project by its name, waits and prints the answer", async () => {
	const got = await run(["start", "Web shop", "-", "--wait", "--text"], {}, "What is two and two?");
	assert.deepEqual(got, { code: 0, out: "Four.\n", err: "" });
	const { sessions } = json(await run(["sessions", "--project", "Web shop"]));
	assert.equal(sessions.length, 1);
	const { id } = sessions[0];
	const sent = json(await run(["send", id, "And two and three?", "--id", "cli-message-1"]));
	assert.deepEqual(json(await run(["send", id, "And two and three?", "--id", "cli-message-1"])), sent);
	assert.equal(json(await run(["wait", id, sent.message])).answer, "Five.");
	assert.equal(json(await run(["read", id])).messages.length, 4);
	assert.equal(json(await run(["show", id])).state, "idle");
	assert.equal(json(await run(["machines", project])).machines.length, 1);
	assert.equal(json(await run(["models", project])).models.length > 0, true);
});

it("tells by its exit code that an answer hadn't come, and that a run was stopped", async () => {
	const slow = await pi.project("Slow", await pi.model("Slow", [callAnswer("bash", { command: "sleep 600" })]));
	const late = await run(["start", slow, "Sleep", "--wait", "--for", "1"]);
	assert.equal(late.code, 3, late.err);
	const { session, message, state } = JSON.parse(late.out);
	assert.equal(state, "working");
	assert.deepEqual(json(await run(["stop", session])), { stopped: true });
	assert.equal((await run(["wait", session, message])).code, 1);
});

it("says what is wrong, without the key", async () => {
	const refused = await run(["projects"], { PI_ROAM_API_KEY: `${key.slice(0, -1)}!` });
	assert.equal(refused.code, 1);
	assert.match(refused.err, /bad_key/);
	assert.ok(!refused.err.includes(key.slice(0, -1)));
	assert.equal((await run(["projects"], { PI_ROAM_API_KEY: "" })).code, 2);
	assert.equal((await run(["dance"])).code, 2);
	assert.equal((await run(["send", "only-a-session"])).code, 2);
	assert.equal((await run(["help"], { PI_ROAM_API_KEY: "" })).code, 0);
});

it("reads the key from a file, and sends it in clear text to this device only", async () => {
	const file = join(pi.folder, "key");
	await writeFile(file, `${key}\n`);
	assert.equal((await run(["key"], { PI_ROAM_API_KEY: "", PI_ROAM_API_KEY_FILE: file })).code, 0);
	const far = await run(["key"], { PI_ROAM_URL: "http://pi.example.com" });
	assert.equal(far.code, 2);
	assert.match(far.err, /https/);
});
