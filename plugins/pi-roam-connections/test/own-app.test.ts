// Signing in with an app of one's own where the pack says how: plain OAuth 2.0, at the pack's addresses alone.
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { CredentialInteraction } from "@earendil-works/pi-roam/v1/server/auth";
import { RETURN_ADDRESS, readOwnApp } from "../plugins/connections/client.ts";
import { AppGone, renewWithApp, runsOut, signInWithApp } from "../plugins/connections/server/own-app.ts";
import { FakeWeb } from "./fake-web.ts";

const AUTH = "https://own-auth.example.com";
const PACK = {
	console: `${AUTH}/apps`,
	steps: [],
	secret: "needed" as const,
	scopes: ["openid", "post"],
	authorize: `${AUTH}/authorize`,
	token: `${AUTH}/token`,
	pkce: true,
};

describe("an app of one's own", () => {
	let web: FakeWeb;
	beforeEach(async () => {
		web = new FakeWeb();
		await web.install();
	});
	afterEach(() => web.uninstall());

	/** `last`: the address the browser ends on, pasted by hand, as when Pi runs on another machine. */
	const go = (last: (url: URL) => string, pages: URL[] = []): CredentialInteraction => {
		const seen = Promise.withResolvers<URL>();
		return {
			signal: AbortSignal.timeout(10_000),
			notify: (notice: { type: string; url?: string }) => {
				if (notice.type !== "auth_url") return;
				pages.push(new URL(notice.url!));
				seen.resolve(pages.at(-1)!);
			},
			prompt: async () => last(await seen.promise),
		} as unknown as CredentialInteraction;
	};
	const back = (more: Record<string, string>) => (url: URL) =>
		`${RETURN_ADDRESS}?${new URLSearchParams({ state: url.searchParams.get("state")!, ...more })}`;

	it("takes a client ID and a secret, and nothing that could break a request", () => {
		assert.deepEqual(readOwnApp('{"id":"a","secret":"b"}'), { id: "a", secret: "b" });
		assert.deepEqual(readOwnApp('{"id":"a","secret":""}'), { id: "a" });
		for (const wrong of ["", "[]", '{"id":""}', '{"id":"a b"}', '{"id":"a","secret":"b\\n"}', '{"secret":"b"}'])
			assert.equal(readOwnApp(wrong), "wrongApp", wrong);
	});

	it("asks for the pack's scopes, sends the secret to its token address only, and renews", async () => {
		const pages: URL[] = [];
		const app = { id: "my-app", secret: "made-up" };
		const tokens = await signInWithApp("Own", PACK, app, go(back({ code: "c" }), pages));
		const [page] = pages;
		assert.equal(`${page!.origin}${page!.pathname}`, PACK.authorize);
		assert.equal(page!.searchParams.get("scope"), "openid post");
		assert.equal(page!.searchParams.get("redirect_uri"), RETURN_ADDRESS);
		assert.ok(!page!.href.includes("made-up"));
		assert.equal(runsOut(tokens), false);
		const [hit] = web.hits;
		assert.deepEqual([web.hits.length, hit!.host, hit!.path], [1, "own-auth.example.com", "/token"]);
		const form = new URLSearchParams(hit!.body);
		assert.deepEqual([form.get("client_secret"), form.get("redirect_uri")], ["made-up", RETURN_ADDRESS]);
		assert.ok(form.get("code_verifier"));
		const next = await renewWithApp(PACK.token, app, tokens);
		assert.notEqual(next.access, tokens.access);
		await assert.rejects(renewWithApp(PACK.token, app, tokens), AppGone, "one renewal token works once");
		await assert.rejects(
			renewWithApp(PACK.token, app, { access: "a" }),
			AppGone,
			"and without one a person signs in",
		);
	});

	it("says why it didn't work, never in the service's words", async () => {
		const app = { id: "my-app" };
		const key = (key: string) => ({ key, message: key });
		await assert.rejects(signInWithApp("Own", PACK, { id: "x" }, go(back({ code: "c" }))), key("wrongApp"));
		await assert.rejects(signInWithApp("Own", PACK, app, go(back({ error: "access_denied" }))), key("notAllowed"));
		await assert.rejects(signInWithApp("Own", PACK, app, go(back({ code: "c", state: "other" }))), key("badAddress"));
		await assert.rejects(
			signInWithApp(
				"Own",
				PACK,
				app,
				go(() => "https://evil.example/callback?code=c"),
			),
			key("badAddress"),
		);
	});
});
