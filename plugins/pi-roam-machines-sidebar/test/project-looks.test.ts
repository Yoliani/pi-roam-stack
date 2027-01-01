// What another plugin's server code learns of a person's project looks and descriptions, on a real server.
import assert from "node:assert/strict";
import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal, until } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { owner, person, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { Phone } from "./app-server/contract.ts";

const HERE = resolve(import.meta.dirname, "..");
const LOOKS = "edgardo.machines.looks";
const DESCRIPTIONS = "edgardo.machines.descriptions";

it("tells a person's looks and descriptions to who asks as them", async () => {
	const folder = await mkdtemp(join(tmpdir(), "machines-looks-"));
	const plugin = join(folder, "machines");
	for (const name of await readdir(HERE))
		if (/\.(ts|tsx|css|json|md)$/.test(name) && name !== "package-lock.json")
			await cp(join(HERE, name), join(plugin, name));
	const app = join(folder, "app-server");
	await cp(join(HERE, "test/app-server"), app, { recursive: true });
	const server = await testServer({ plugins: [plugin, app] }, context);
	try {
		const me = await owner(server, context);
		const root = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const berta = await person(server, { name: "Berta", in: [root] }, context);
		const as = (who: { readonly person: typeof me.person }) =>
			({ principal: { kind: "person", person: who.person, name: "x" } as PiRoamPrincipal }) as const;
		const keep = (who: typeof me, key: string, value: unknown) =>
			server.host.root(
				async (ctx) => (await ctx.get(MyPreferences, { key: key as never })).set({ version: 1, value }, ctx),
				context,
				as(who),
			);
		const looksOf = (who: typeof me) =>
			server.host.root(
				async (ctx) => await until((await ctx.get(Phone, {})).looks, () => true, within("looks", ctx)),
				context,
				as(who),
			);
		// As version 0.9.0 kept them.
		await keep(me, LOOKS, [{ project: "shop", icon: "icon:rocket-launch", color: "teal" }]);
		const [old] = await looksOf(me);
		assert.deepEqual(
			[old?.project, old?.icon, old?.color, old?.description],
			["shop", "icon:rocket-launch", "teal", ""],
		);
		assert.equal(old?.box, "0 -960 960 960");
		assert.match(old?.shape ?? "", /^m/i);

		await keep(me, LOOKS, [
			{ project: "shop", icon: "emoji:🌱", color: "" },
			{ project: "tools", icon: "icon:not-here", color: "" },
		]);
		await keep(me, DESCRIPTIONS, [
			{ project: "shop", description: "Sells seeds" },
			{ project: "notes", description: "Field notes" },
		]);
		// One with a description alone is listed too.
		assert.deepEqual(await looksOf(me), [
			{ project: "shop", icon: "emoji:🌱", color: "", description: "Sells seeds", shape: "", box: "" },
			{ project: "tools", icon: "icon:not-here", color: "", description: "", shape: "", box: "" },
			{ project: "notes", icon: "", color: "", description: "Field notes", shape: "", box: "" },
		]);
		// Another person learns their own, not mine.
		assert.deepEqual(await looksOf(berta), []);
		// No person, no looks.
		await assert.rejects(
			server.host.root(
				async (ctx) => until((await ctx.get(Phone, {})).looks, () => true, within("looks", ctx)),
				context,
			),
		);
	} finally {
		await server.close(context);
		await rm(folder, { recursive: true, force: true });
	}
});
