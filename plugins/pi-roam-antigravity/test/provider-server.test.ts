// The model provider on the server: a sign-in made after Pi started is noticed at the next request.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal, until } from "@earendil-works/pi-roam/v1";
import { thingIdFor } from "@earendil-works/pi-roam/v1/server";
import { ids, type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { AntigravityProvider } from "../contract.ts";
import { antigravityPlugin } from "../plugin.ts";
import antigravityServer from "../server.ts";

let k: KindServer<typeof AntigravityProvider>;
beforeEach(async () => {
	process.env.PI_ANTIGRAVITY_COMMAND = fileURLToPath(new URL("fake-agy.mjs", import.meta.url));
	process.env.FAKE_AGY_SIGNED_OUT = "1";
	k = await kindServer(
		{ name: antigravityPlugin.name, root: fileURLToPath(new URL("../", import.meta.url)), server: antigravityServer },
		AntigravityProvider,
		context,
	);
});
afterEach(async () => {
	delete process.env.PI_ANTIGRAVITY_COMMAND;
	delete process.env.FAKE_AGY_SIGNED_OUT;
	await k.close();
});

it("notices a login made meanwhile at the next request, without a Refresh", async () => {
	const session = ids.session("s1");
	const workspace = await k.workspace(session);
	const agent: PiRoamPrincipal = { kind: "worker", session };
	await k.holding(agent, workspace, thingIdFor(k.pi, AntigravityProvider, "antigravity"), async (ref, ctx) => {
		await until(ref.info, (info) => info.catalog.kind === "failed", within("the first look", ctx));
		await assert.rejects(ref.authorize!({}, ctx), /agy login/);
		delete process.env.FAKE_AGY_SIGNED_OUT;
		assert.equal((await ref.authorize!({}, ctx)).source, "Antigravity CLI");
		await until(ref.info, (info) => info.status === "signedIn", within("its models", ctx));
	});
});
