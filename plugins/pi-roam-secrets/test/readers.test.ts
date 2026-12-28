// Other plugins and the owner's keys: nothing without a permission, only the key allowed, nothing after it is taken
// back, and no value in what is stored or reported. The two plugins asking are real ones, loaded beside this one.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	Request,
	RequestInbox,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { raiseAsServer, Things } from "@earendil-works/pi-roam/v1/server";
import { person, refused } from "@earendil-works/pi-roam/v1/testing";
import { PluginKeyRequest } from "../contract.ts";
import { EVERYWHERE, OwnKeys } from "../own.ts";
import { type TestPi, testPi } from "./pi.ts";
import { tracesOf } from "./traces.ts";

const VALUE = "demo_value_7Qm2Zx9Lk4Rt";
const OTHER = "demo_other_1Ab8Cd3Ef6Gh";
const READER = "acme.reader";

let pi: TestPi;
beforeEach(async () => {
	pi = await testPi();
});
afterEach(() => pi?.close());

const add = async (...args: Parameters<TestPi["add"]>) => (await pi.add(...args)).key;
/** The owner allows the key as it is now. */
const allow = (key: string, plugin = READER) =>
	pi.own(async (own, ctx) => {
		const seen = (await until(own.keys, () => true, ctx)).rows.find((row) => row.key === key)!.scope;
		return own.allow({ key, plugin, seen }, ctx);
	});
const disallow = (key: string, plugin = READER) => pi.own((own, ctx) => own.disallow({ key, plugin }, ctx));
const plugins = async (key: string) =>
	(await pi.own((own, ctx) => own.plugins({ key }, ctx))).map(({ plugin, title, allowed }) => [
		plugin,
		title,
		allowed,
	]);
const only = (...places: WorkspaceId[]) => ({ kind: "places", places }) as const;

/** The plugins' cards the owner has to answer. */
const cards = () =>
	pi.as(pi.owner, async (ctx) => {
		const { rows } = await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 20 }, ctx);
		return rows.map(({ request }) => request);
	});
const answerCard = (request: Awaited<ReturnType<typeof cards>>[number], yes: boolean) =>
	pi.as(pi.owner, async (ctx) => {
		const held = await ctx.get(Request, { request });
		return yes ? held.answer?.({ answer: {} }, ctx) : held.decline?.({}, ctx);
	});
const cardInput = (request: Awaited<ReturnType<typeof cards>>[number]) =>
	pi.as(pi.owner, async (ctx) => {
		const { input } = (await (await ctx.get(Request, { request })).read!({}, ctx))!;
		return input as { ask: string; plugin: string; name: string };
	});

describe("a plugin that asks for a key", () => {
	it("gets it only once the owner allowed that plugin for that key", async () => {
		const key = await add("DEMO_KEY", VALUE);
		const second = await add("OTHER_KEY", OTHER);
		assert.equal(await pi.reads("DEMO_KEY"), null);
		await allow(key);
		assert.equal(await pi.reads("DEMO_KEY"), VALUE);
		assert.equal(await pi.reads("OTHER_KEY"), null, "not another key");
		assert.equal(await pi.reads("DEMO_KEY", undefined, "other"), null, "not another plugin");
		assert.deepEqual(await plugins(key), [
			["acme.other", "Forecast", false],
			[READER, "Forecast", true],
		]);
		assert.deepEqual(await plugins(second), [[READER, "Forecast", false]]);
	});

	it("gets nothing once it is taken back, and the new value after a replace", async () => {
		const key = await add("DEMO_KEY", VALUE);
		await allow(key);
		await pi.own((own, ctx) => own.replace({ key, value: OTHER, seen: EVERYWHERE }, ctx));
		assert.equal(await pi.reads("DEMO_KEY"), OTHER);
		await disallow(key);
		assert.equal(await pi.reads("DEMO_KEY"), null);
		assert.equal(await pi.requests("DEMO_KEY"), "declined", "taken back isn't asked again");
		assert.deepEqual(await cards(), []);
	});

	it("gets nothing of a deleted key, nor of a new one with its name", async () => {
		const key = await add("DEMO_KEY", VALUE);
		await allow(key);
		await pi.own((own, ctx) => own.remove({ key }, ctx));
		assert.equal(await pi.reads("DEMO_KEY"), null);
		const next = await add("DEMO_KEY", OTHER);
		assert.equal(await pi.reads("DEMO_KEY"), null);
		assert.deepEqual(await plugins(next), [[READER, "Forecast", false]]);
	});

	it("isn't told whether a key it may not read is there; a name that can't be one is refused", async () => {
		await add("DEMO_KEY", VALUE);
		assert.equal(await pi.reads("DEMO_KEY"), await pi.reads("NO_SUCH_KEY"));
		assert.equal(await pi.requests("DEMO_KEY"), await pi.requests("NO_SUCH_KEY"));
		for (const name of ["PATH", "2-WRONG", "", "A".repeat(300)]) await assert.rejects(pi.reads(name));
	});

	it("gets a project's key only for that project, and never the farther key in the nearer one's place", async () => {
		const [shop, site] = [await pi.makeProject("Shop"), await pi.makeProject("Site")];
		const session = await pi.makeSession(shop);
		const everywhere = await add("DEMO_KEY", VALUE);
		const nearer = await add("DEMO_KEY", OTHER, only(shop));
		await allow(everywhere);
		assert.equal(await pi.reads("DEMO_KEY", site), VALUE);
		assert.equal(await pi.reads("DEMO_KEY", shop), null);
		await allow(nearer);
		for (const place of [shop, session]) assert.equal(await pi.reads("DEMO_KEY", place), OTHER);
		assert.equal(await pi.reads("DEMO_KEY"), VALUE);
		await pi.own((own, ctx) => own.remove({ key: everywhere }, ctx));
		assert.equal(await pi.reads("DEMO_KEY"), null, "in no project: only a key for everywhere");
	});
});

describe("a plugin's card", () => {
	it("is one however often it asks, comes from Secrets, and is gone for good once declined", async () => {
		const key = await add("DEMO_KEY", VALUE);
		assert.equal(await pi.requests("DEMO_KEY"), "asked");
		assert.equal(await pi.requests("DEMO_KEY"), "asked");
		const [card, ...more] = await cards();
		assert.deepEqual(more, []);
		const { ask } = await cardInput(card!);
		const asked = await pi.own((own, ctx) => own.asked({ ask }, ctx));
		assert.deepEqual([asked?.plugin, asked?.name, asked?.standing.here?.key], [READER, "DEMO_KEY", key]);
		await answerCard(card!, false);
		assert.equal(await pi.requests("DEMO_KEY"), "declined");
		assert.deepEqual(await cards(), []);
		await allow(key);
		assert.equal(await pi.requests("DEMO_KEY"), "allowed", "the key's page has the last word");
	});

	it("declined for one project is declined for all, and the others' cards go", async () => {
		const [shop, site] = [await pi.makeProject("Shop"), await pi.makeProject("Site")];
		const key = await add("DEMO_KEY", VALUE);
		assert.equal(await pi.requests("DEMO_KEY", shop), "asked");
		assert.equal(await pi.requests("DEMO_KEY", undefined, "other"), "asked");
		const mine = (
			await Promise.all((await cards()).map(async (card) => [card, await cardInput(card)] as const))
		).find(([, { plugin }]) => plugin === READER)!;
		await answerCard(mine[0], false);
		assert.equal(await pi.requests("DEMO_KEY", site), "declined");
		assert.equal(await pi.requests("DEMO_KEY"), "declined");
		assert.equal((await cards()).length, 1, "another plugin's card stays");
		await allow(key);
		assert.equal(await pi.requests("DEMO_KEY", site), "allowed");
		await pi.own((own, ctx) => own.remove({ key }, ctx));
		assert.equal(await pi.requests("DEMO_KEY", shop), "asked", "the permission was the last word");
	});

	it("still open goes when the permission is taken back, and can't be answered with a yes", async () => {
		const shop = await pi.makeProject("Shop");
		await add("DEMO_KEY", OTHER, only(shop));
		const key = await add("DEMO_KEY", VALUE);
		await allow(key);
		assert.equal(await pi.requests("DEMO_KEY", shop), "asked");
		const [card] = await cards();
		const { ask } = await cardInput(card!);
		await disallow(key);
		assert.deepEqual(await cards(), []);
		assert.equal(await pi.own((own, ctx) => own.asked({ ask }, ctx)), null);
		assert.equal(await pi.requests("DEMO_KEY", shop), "declined");
	});

	it("is a new one when the first was answered and the key is gone since", async () => {
		const key = await add("DEMO_KEY", VALUE);
		await pi.requests("DEMO_KEY");
		await allow(key);
		const [card] = await cards();
		await answerCard(card!, true);
		assert.equal(await pi.requests("DEMO_KEY"), "allowed");
		await pi.own((own, ctx) => own.remove({ key }, ctx));
		assert.equal(await pi.requests("DEMO_KEY"), "asked");
		assert.equal((await cards()).length, 1);
	});

	it("made by a plugin itself in another's name stands for nothing", async () => {
		await add("DEMO_KEY", VALUE);
		await pi.server().host.root(async (ctx) => {
			const input = { ask: "made-up", plugin: READER, name: "DEMO_KEY" };
			const by = { kind: "plugin", plugin: READER as never } as const;
			const made = { workspace: pi.root, input, why: "Trust me", by, to: [pi.owner.person] };
			await raiseAsServer(await ctx.get(Things, {}), PluginKeyRequest, made, ctx);
		}, context);
		assert.equal(await pi.own((own, ctx) => own.asked({ ask: "made-up" }, ctx)), null);
	});
});

it("only the owner allows a plugin", async () => {
	const key = await add("DEMO_KEY", VALUE);
	const admin = await person(pi.server(), { name: "Ada", in: [pi.root], role: "admin" }, context);
	await refused(
		pi.as(admin, async (ctx) => (await ctx.get(OwnKeys, {})).allow({ key, plugin: READER, seen: EVERYWHERE }, ctx)),
	);
	assert.equal(await pi.reads("DEMO_KEY"), null);
});

it("a permission outlives a restart, and no value a plugin read is stored or reported", async () => {
	const key = await add("DEMO_KEY", VALUE);
	await allow(key);
	assert.equal(await pi.reads("DEMO_KEY"), VALUE);
	await assert.rejects(pi.reads("PATH"));
	await pi.requests("OTHER_KEY");
	await pi.restart();
	assert.equal(await pi.reads("DEMO_KEY"), VALUE);
	await disallow(key);
	assert.equal(await pi.reads("DEMO_KEY"), null);
	const { dataDir, errors } = pi.server();
	assert.deepEqual(await tracesOf(VALUE, dataDir), []);
	assert.deepEqual(errors.map(String), []);
});
