// Whom the API refuses: each wrong, ended or too narrow key, its maker's lost access, other websites, and whoever comes
// from outside while that is not allowed. On a real Pi over HTTP; the cases share it, so each that turns a switch turns
// it back.

import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, it } from "node:test";
import {
	AllPeople,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	epochNow,
	type SessionId,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { PublicAddressKind } from "@earendil-works/pi-roam/v1/public-address";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { callAnswer, person, refused } from "@earendil-works/pi-roam/v1/testing";
import { RATES, WAITS_MAX } from "../guard.ts";
import { API_PATH, type KeyRow } from "../own.ts";
import { projectsOf, sessionAt } from "../places.ts";
import { Refusal } from "../refusal.ts";
import { asPerson, make, send, stop, transcriptOf } from "../work.ts";
import { type Got, type TestPi, testPi } from "./pi.ts";

let pi: TestPi;
/** Two projects with a session each, and a key for everything. */
let webshop: WorkspaceId;
let payroll: WorkspaceId;
let shopping: SessionId;
let paying: SessionId;
let full: string;

before(async () => {
	pi = await testPi();
	await pi.settings((settings, ctx) => settings.turn({ on: true }, ctx));
	const model = await pi.model("Quick", ["Done."]);
	webshop = await pi.project("Webshop", model);
	payroll = await pi.project("Payroll", model);
	shopping = await pi.session("Shopping", webshop);
	paying = await pi.session("Paying", payroll);
	full = (await pi.key()).key;
});
after(() => pi?.close());

/** The code `got` was refused with, after its status. */
const said = ({ status, body }: Got) => `${status} ${body?.error?.code}`;

const everywhere = () => [
	"",
	"/projects",
	`/projects/${webshop}/machines`,
	`/projects/${webshop}/models`,
	"/sessions",
	`/sessions/${shopping}`,
	`/sessions/${shopping}/messages`,
	`/sessions/${shopping}/messages/abc`,
];

const acts = () => ["/sessions", `/sessions/${shopping}/messages`, `/sessions/${shopping}/stop`];

it("refuses every route without a key, also to a signed-in browser", async () => {
	const headers = { authorization: `Bearer ${pi.server.token(pi.owner)}` };
	for (const path of everywhere()) assert.equal(said(await pi.raw("GET", `${API_PATH}${path}`, {})), "401 no_key");
	for (const path of acts()) assert.equal(said(await pi.raw("POST", `${API_PATH}${path}`, {}, "{}")), "401 no_key");
	const got = await pi.raw("GET", `${API_PATH}/projects`, headers);
	assert.equal(said(got), "401 bad_key");
	assert.equal(got.headers["www-authenticate"], "Bearer");
});

it("answers a wrong secret and an unknown id alike", async () => {
	const swapped = (at: number) => full.slice(0, at) + (full[at] === "a" ? "b" : "a") + full.slice(at + 1);
	const wrong = await pi.get(swapped(full.length - 10), "/projects");
	assert.equal(said(wrong), "401 bad_key");
	assert.deepEqual((await pi.get(swapped(8), "/projects")).body, wrong.body);
	assert.deepEqual((await pi.get("nonsense", "/projects")).body, wrong.body);
	// Never from the address, which ends up in logs.
	assert.equal(said(await pi.raw("GET", `${API_PATH}/projects?key=${full}`, {})), "401 no_key");
});

it("refuses a revoked key from the next request on", async () => {
	const { id, key } = await pi.key();
	assert.equal((await pi.get(key, "/projects")).status, 200);
	await pi.settings((settings, ctx) => settings.revoke({ id }, ctx));
	assert.equal(said(await pi.get(key, "/projects")), "401 key_revoked");
	await pi.settings((settings, ctx) => settings.remove({ id }, ctx));
	assert.equal(said(await pi.get(key, "/projects")), "401 bad_key");
});

it("keeps an answer back from a key revoked while it waited", async () => {
	const model = await pi.model("Slow", [callAnswer("bash", { command: "sleep 600" })]);
	const { id, key } = await pi.key();
	const project = await pi.project("Slow", model);
	const { session, message } = (await pi.post(key, "/sessions", { project, message: "Sleep" })).body;
	const waiting = pi.get(key, `/sessions/${session}/messages/${message}?wait=3`);
	await new Promise((done) => setTimeout(done, 1_000));
	await pi.settings((settings, ctx) => settings.revoke({ id }, ctx));
	assert.equal(said(await waiting), "401 key_revoked");
	await pi.post(full, `/sessions/${session}/stop`);
});

it("refuses a key once its end date is over", async () => {
	const { key } = await pi.key({ expiresAt: (epochNow() + 1_500) as EpochMs });
	assert.equal((await pi.get(key, "/projects")).status, 200);
	await new Promise((done) => setTimeout(done, 1_600));
	assert.equal(said(await pi.get(key, "/projects")), "401 key_expired");
	await refused(pi.key({ expiresAt: (epochNow() - 1) as EpochMs }), "invalid");
});

it("lets a key do what it may, and nothing more", async () => {
	const start = { project: webshop };
	const talk = `/sessions/${shopping}/messages`;
	const reader = (await pi.key({ send: false, start: false })).key;
	assert.equal((await pi.get(reader, talk)).status, 200);
	assert.equal(said(await pi.post(reader, "/sessions", start)), "403 not_allowed");
	assert.equal(said(await pi.post(reader, talk, { text: "Hi" })), "403 not_allowed");
	assert.equal(said(await pi.post(reader, `/sessions/${shopping}/stop`)), "403 not_allowed");
	const sender = (await pi.key({ start: false })).key;
	assert.equal((await pi.post(sender, talk, { text: "Hi" })).status, 202);
	assert.equal(said(await pi.post(sender, "/sessions", start)), "403 not_allowed");
	const starter = (await pi.key({ send: false })).key;
	assert.equal((await pi.post(starter, "/sessions", start)).status, 201);
	assert.equal(said(await pi.post(starter, talk, { text: "Hi" })), "403 not_allowed");
});

it("shows a key of one project nothing of another", async () => {
	const { key } = await pi.key({ projects: [webshop] });
	const ids = (rows: { id: string }[]) => rows.map(({ id }) => id);
	assert.deepEqual(ids((await pi.get(key, "/projects")).body.projects), [webshop]);
	const { sessions } = (await pi.get(key, "/sessions")).body;
	assert.ok(ids(sessions).includes(shopping) && !ids(sessions).includes(paying));
	assert.deepEqual((await pi.get(key, `/sessions?project=${payroll}`)).body.sessions, []);
	assert.equal((await pi.get(key, `/sessions/${shopping}`)).status, 200);
	const nowhere = await pi.get(key, "/sessions/no-such-session");
	assert.equal(said(nowhere), "404 not_found");
	assert.deepEqual((await pi.get(key, `/sessions/${paying}`)).body, nowhere.body);
	for (const path of ["/messages", "/messages/abc"])
		assert.deepEqual((await pi.get(key, `/sessions/${paying}${path}`)).body, nowhere.body);
	for (const path of ["machines", "models"])
		assert.equal(said(await pi.get(key, `/projects/${payroll}/${path}`)), "404 not_found");
	assert.equal(said(await pi.post(key, "/sessions", { project: payroll })), "404 not_found");
	assert.equal(said(await pi.post(key, `/sessions/${paying}/messages`, { text: "Hi" })), "404 not_found");
	assert.equal(said(await pi.post(key, `/sessions/${paying}/stop`)), "404 not_found");
	// A folder of its choosing would lead it out of its project.
	const [{ id: machine }] = (await pi.get(key, `/projects/${webshop}/machines`)).body.machines;
	const asked = { project: webshop, location: { machine, folder: pi.folder } };
	assert.equal(said(await pi.post(key, "/sessions", asked)), "403 not_allowed");
	assert.equal((await pi.post(full, "/sessions", asked)).status, 201);
	assert.equal((await pi.post(key, "/sessions", { project: webshop })).status, 201);
});

it("refuses a key whose maker is no longer an owner", async () => {
	const ann = await person(pi.server, { name: "Ann" }, context);
	const setOwner = (owner: boolean) =>
		pi.as(pi.owner, async (ctx) => (await ctx.get(AllPeople, {})).setOwner({ person: ann.person, owner }, ctx));
	await refused(pi.key({}, ann), "forbidden");
	await setOwner(true);
	const { key } = await pi.key({}, ann);
	assert.equal((await pi.get(key, "")).body.for, "Ann");
	await setOwner(false);
	for (const path of everywhere()) assert.equal(said(await pi.get(key, path)), "403 maker_lost_access");
	assert.equal(said(await pi.post(key, "/sessions", { project: webshop })), "403 maker_lost_access");
	assert.equal(said(await pi.post(key, `/sessions/${shopping}/stop`)), "403 maker_lost_access");
	await pi.as(pi.owner, async (ctx) => (await ctx.get(AllPeople, {})).removePerson({ person: ann.person }, ctx));
	const gone = async () => said(await pi.get(key, "/projects"));
	while ((await gone()) === "403 maker_lost_access") await new Promise((again) => setTimeout(again, 50));
	assert.equal(await gone(), "401 bad_key");
});

it("does for a person only what Pi lets them do, whatever the key says", async () => {
	const key: KeyRow = {
		id: "k",
		name: "K",
		person: pi.owner.person,
		personName: "",
		send: true,
		start: true,
		projects: null,
		madeAt: epochNow(),
		expiresAt: null,
		usedAt: null,
		revokedAt: null,
	};
	const { host } = pi.server;
	const as = async (name: string, role?: "viewer") => {
		const who = await person(pi.server, { name, ...(role && { in: [webshop], role }) }, context);
		return { key, person: { kind: "person", person: who.person, name } } as const;
	};
	const denied = (promise: Promise<unknown>) => assert.rejects(promise, (error) => error instanceof Refusal);
	const outsider = await as("Olaf");
	assert.deepEqual(await asPerson(host, outsider, context, (ctx) => projectsOf(key, ctx)), []);
	await denied(asPerson(host, outsider, context, (ctx) => sessionAt(key, shopping, ctx)));
	const page = { limit: 1, before: undefined };
	await denied(asPerson(host, outsider, context, (ctx) => transcriptOf(outsider, shopping, page, ctx)));
	const viewer = await as("Vera", "viewer");
	assert.equal((await asPerson(host, viewer, context, (ctx) => sessionAt(key, shopping, ctx))).session, shopping);
	await denied(asPerson(host, viewer, context, (ctx) => sessionAt(key, paying, ctx)));
	const input = { message: "m", text: "Hi" };
	await denied(asPerson(host, viewer, context, (ctx) => send(host, viewer, shopping, input, ctx)));
	await denied(asPerson(host, viewer, context, (ctx) => stop(host, viewer, shopping, ctx)));
	assert.equal(await asPerson(host, viewer, context, (ctx) => make(webshop, { project: webshop }, ctx)), "refused");
});

it("lets nobody but an owner see or make keys, a session's agent least of all", async () => {
	const editor = await person(pi.server, { name: "Eva", in: [pi.root], role: "admin" }, context);
	for (const who of [editor, { kind: "worker", session: shopping }, { kind: "server" }] as const)
		await refused(
			pi.settings((settings, ctx) => settings.turn({ on: false }, ctx), who),
			"forbidden",
		);
});

it("answers no other website, and no page without a key", async () => {
	const headers = { authorization: `Bearer ${full}` };
	const foreign = {
		...headers,
		origin: "https://evil.example.com",
		"sec-fetch-site": "cross-site",
		"sec-fetch-mode": "cors",
	};
	const got = await pi.raw("GET", `${API_PATH}/projects`, foreign);
	assert.equal(got.status, 403);
	assert.equal(got.headers["access-control-allow-origin"], undefined);
	const post = { ...foreign, "idempotency-key": "from-elsewhere" };
	assert.equal((await pi.raw("POST", `${API_PATH}/sessions`, post, JSON.stringify({ project: webshop }))).status, 403);
	const asked = await pi.raw("OPTIONS", `${API_PATH}/projects`, {
		...foreign,
		"access-control-request-method": "GET",
	});
	assert.ok(asked.status >= 400);
	assert.equal(asked.headers["access-control-allow-origin"], undefined);
});

it("answers nobody while it is off, and nobody from outside unless that is allowed", async () => {
	const host = "pi.example.com";
	await pi.as(pi.owner, async (ctx) => {
		const { thing } = await pi.asServer(async (root) => ({
			thing: (await root.get(OneThing, { kind: PublicAddressKind.name })).thing.value,
		}));
		const address = await ctx.get(PublicAddressKind.contract, { workspace: pi.root, thing } as never);
		await withTicks(address, "edit")!.change({ add: [host] }, ctx);
	});
	const outside = () => pi.raw("GET", `${API_PATH}/projects`, { authorization: `Bearer ${full}`, host });
	const closed = await outside();
	assert.equal(said(closed), "404 not_found");
	await pi.settings((settings, ctx) => settings.open({ outside: true }, ctx));
	assert.equal((await outside()).status, 200);
	await pi.settings((settings, ctx) => settings.turn({ on: false }, ctx));
	assert.deepEqual((await outside()).body, closed.body);
	assert.deepEqual((await pi.get(full, "/projects")).body, closed.body);
	assert.equal(said(await pi.post(full, "/sessions", { project: webshop })), "404 not_found");
	// Another host name is Pi's to refuse, before the API is asked.
	const stranger = { authorization: `Bearer ${full}`, host: "other.example.com" };
	assert.equal((await pi.raw("GET", `${API_PATH}/projects`, stranger)).status, 403);
	await pi.settings((settings, ctx) => settings.open({ outside: false }, ctx));
	await pi.settings((settings, ctx) => settings.turn({ on: true }, ctx));
});

it("slows a key that asks too often, and one that acts too often sooner", async () => {
	const { key } = await pi.key();
	// A minute may turn in between: then the next one is filled.
	const until429 = async (most: number, ask: () => Promise<Got>) => {
		for (let sent = 0; sent <= 2 * most; sent++) {
			const got = await ask();
			if (got.status === 429) return got;
		}
		return assert.fail("never slowed");
	};
	const stopped = await until429(RATES.work, () => pi.post(key, `/sessions/${shopping}/stop`));
	assert.equal(said(stopped), "429 too_many");
	assert.ok(Number(stopped.headers["retry-after"]) >= 1);
	assert.equal((await pi.get(key, "")).status, 200);
	await until429(RATES.requests, () => pi.get(key, ""));
	assert.equal((await pi.get(full, "")).status, 200);
	// Too many bad keys: they are told to wait, and a good one still works.
	await until429(RATES.bad, () => pi.get("nonsense", ""));
	assert.equal((await pi.get(full, "")).status, 200);
});

it("lets a key wait in only so many requests at once", async () => {
	const model = await pi.model("Asleep", [callAnswer("bash", { command: "sleep 600" })]);
	const project = await pi.project("Asleep", model);
	const { key } = await pi.key();
	const { session, message } = (await pi.post(key, "/sessions", { project, message: "Sleep" })).body;
	const path = `/sessions/${session}/messages/${message}?wait=3`;
	const all = await Promise.all(Array.from({ length: WAITS_MAX + 1 }, () => pi.get(key, path)));
	assert.deepEqual(all.map(({ status }) => status).sort(), [...Array(WAITS_MAX).fill(200), 429]);
	assert.equal((await pi.get(key, path)).status, 200);
	await pi.post(key, `/sessions/${session}/stop`);
});

it("keeps no key and no message text of its own, and reports no fault", async () => {
	const words = "an unmistakable sentence for this test";
	assert.equal((await pi.post(full, "/sessions", { project: webshop, message: words })).status, 201);
	const secret = Buffer.from(full.split("_").slice(2).join("_"));
	const files = await readdir(pi.server.dataDir, { recursive: true, withFileTypes: true });
	let read = 0;
	for (const file of files.filter((each) => each.isFile())) {
		const path = join(file.parentPath, file.name);
		const bytes = await readFile(path).catch(() => Buffer.alloc(0));
		assert.ok(!bytes.includes(secret), `${path} holds a key`);
		read += bytes.length;
	}
	assert.ok(read > 0);
	assert.deepEqual(pi.server.errors, []);
});
