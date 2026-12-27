// Signing in with an app the person registered at the service, for a service without an MCP server that knows how: plain
// OAuth 2.0 at the addresses its pack names.
import { createHash } from "node:crypto";
import type { CredentialInteraction } from "@earendil-works/pi-roam/v1/server/auth";
import { type OwnApp, RETURN_PORT } from "../client.ts";
import { isRecord } from "../json.ts";
import { comeBack, random, SignInProblem } from "./come-back.ts";
import { publicFetch } from "./net.ts";
import type { PackApp } from "./packs.ts";

/** What the service gave. Without `refresh` a person signs in again once it has run out. */
export interface AppTokens {
	readonly access: string;
	readonly refresh?: string;
	readonly expires?: number;
}
/** The service no longer takes the sign-in: only a person can sign in again. */
export class AppGone extends Error {}

const EARLY_MS = 60_000;
export const runsOut = ({ expires }: AppTokens) => expires !== undefined && expires - EARLY_MS <= Date.now();

async function ask(url: string, app: OwnApp, form: Record<string, string>, signal?: AbortSignal) {
	const limit = AbortSignal.timeout(30_000);
	const response = await publicFetch(url, {
		method: "POST",
		headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
		body: new URLSearchParams({
			...form,
			client_id: app.id,
			...(app.secret ? { client_secret: app.secret } : {}),
		}).toString(),
		signal: signal ? AbortSignal.any([signal, limit]) : limit,
	});
	const body: unknown = await response.json().catch(() => undefined);
	return { ok: response.ok, status: response.status, body: isRecord(body) ? body : {} };
}

function tokensIn(body: Record<string, unknown>, before?: AppTokens): AppTokens | undefined {
	const { access_token: access, expires_in: lasts, refresh_token: given } = body;
	if (typeof access !== "string" || access === "") return undefined;
	const refresh = typeof given === "string" ? given : before?.refresh;
	const seconds = Number(lasts);
	return {
		access,
		...(refresh ? { refresh } : {}),
		...(Number.isFinite(seconds) && seconds > 0 ? { expires: Date.now() + seconds * 1000 } : {}),
	};
}

export function signInWithApp(
	title: string,
	{ authorize, pkce, scopes, token }: PackApp & { readonly authorize: string; readonly token: string },
	app: OwnApp,
	interaction: CredentialInteraction,
): Promise<AppTokens> {
	const verifier = random();
	const page = (redirect: string, state: string) => {
		const url = new URL(authorize);
		for (const [name, value] of Object.entries({
			response_type: "code",
			client_id: app.id,
			redirect_uri: redirect,
			scope: scopes.join(" "),
			state,
			...(pkce
				? {
						code_challenge: createHash("sha256").update(verifier).digest("base64url"),
						code_challenge_method: "S256",
					}
				: {}),
		}))
			url.searchParams.set(name, value);
		return url.href;
	};
	return comeBack({ by: title, page, port: RETURN_PORT }, interaction, async (code, redirect) => {
		const form = { grant_type: "authorization_code", code, redirect_uri: redirect };
		const { body, ok, status } = await ask(
			token,
			app,
			pkce ? { ...form, code_verifier: verifier } : form,
			interaction.signal,
		);
		const tokens = ok ? tokensIn(body) : undefined;
		if (tokens) return tokens;
		throw new SignInProblem(status === 401 || body.error === "invalid_client" ? "wrongApp" : "unfinished");
	});
}

/** Throws `AppGone` when only a person can sign in again. */
export async function renewWithApp(token: string, app: OwnApp, kept: AppTokens): Promise<AppTokens> {
	if (!kept.refresh) throw new AppGone();
	const { body, ok, status } = await ask(token, app, { grant_type: "refresh_token", refresh_token: kept.refresh });
	const next = ok ? tokensIn(body, kept) : undefined;
	if (next) return next;
	if (status === 400 || status === 401) throw new AppGone();
	throw new Error("The service didn't renew the sign-in");
}
