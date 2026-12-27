// Google's sign-in for a desktop app: the browser comes back to this machine, and Pi keeps a lasting sign-in.
import { createHash } from "node:crypto";
import type { CredentialInteraction } from "@earendil-works/pi-roam/v1/server/auth";
import type { Client } from "../client.ts";
import { isRecord } from "../json.ts";
import { type BuiltInId, SERVICES } from "../services.ts";
import { comeBack, random, SignInProblem } from "./come-back.ts";
import type { Credential, Provider, Sending } from "./providers.ts";

const AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const EARLY_MS = 60_000;
const REQUEST_MS = 30_000;

/** Google no longer takes the kept sign-in: only a person can sign in again. */
export class SignInGone extends Error {}

/** Where each service says whose account it is. What Pi already asks for is enough. */
const ACCOUNTS: Readonly<Record<BuiltInId, { readonly url: string; read(body: Record<string, unknown>): unknown }>> = {
	gmail: { url: "https://gmail.googleapis.com/gmail/v1/users/me/profile", read: (body) => body.emailAddress },
	drive: {
		url: "https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)",
		read: ({ user }) => (isRecord(user) ? user.emailAddress : undefined),
	},
};

const sendScope = (service: BuiltInId, sending: Sending) => {
	const { sendScope } = SERVICES[service];
	return sending !== "no" && sendScope ? [sendScope] : [];
};

function signInUrl(
	service: BuiltInId,
	sending: Sending,
	clientId: string,
	redirect: string,
	state: string,
	verifier: string,
) {
	const url = new URL(AUTHORIZE);
	url.search = new URLSearchParams({
		client_id: clientId,
		redirect_uri: redirect,
		response_type: "code",
		scope: [...SERVICES[service].scopes, ...sendScope(service, sending)].join(" "),
		// Both are needed for a sign-in that lasts longer than an hour, also when somebody connects again.
		access_type: "offline",
		prompt: "consent",
		state,
		code_challenge: createHash("sha256").update(verifier).digest("base64url"),
		code_challenge_method: "S256",
	}).toString();
	return url.href;
}

async function askForToken(form: Record<string, string>, signal?: AbortSignal) {
	const limit = AbortSignal.timeout(REQUEST_MS);
	const response = await fetch(TOKEN_URL, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams(form),
		redirect: "error",
		signal: signal ? AbortSignal.any([signal, limit]) : limit,
	});
	const body: unknown = await response.json().catch(() => undefined);
	return { ok: response.ok, body: isRecord(body) ? body : {} };
}

const expiry = (body: Record<string, unknown>) => Date.now() + (Number(body.expires_in) || 3600) * 1000;

async function exchange(
	service: BuiltInId,
	sending: Sending,
	client: Client,
	code: string,
	redirect: string,
	verifier: string,
	signal: AbortSignal,
): Promise<Credential> {
	const { body, ok } = await askForToken(
		{
			grant_type: "authorization_code",
			client_id: client.id,
			client_secret: client.secret,
			code,
			redirect_uri: redirect,
			code_verifier: verifier,
		},
		signal,
	);
	if (!ok) throw new SignInProblem(body.error === "invalid_client" ? "wrongClient" : "unfinished");
	const { access_token: access, refresh_token: refresh, scope } = body;
	if (typeof access !== "string" || typeof refresh !== "string") throw new SignInProblem("unfinished");
	const granted = new Set(typeof scope === "string" ? scope.split(" ") : []);
	if (!SERVICES[service].scopes.every((one) => granted.has(one))) throw new SignInProblem("unticked");
	if (sending === "must" && !sendScope(service, sending).every((one) => granted.has(one)))
		throw new SignInProblem("untickedSend");
	return { service, client, access, refresh, expires: expiry(body), scopes: [...granted] };
}

export const isFresh = ({ expires }: Credential) => expires - EARLY_MS > Date.now();

async function renew(kept: Credential): Promise<Credential> {
	const { body, ok } = await askForToken({
		grant_type: "refresh_token",
		client_id: kept.client.id,
		client_secret: kept.client.secret,
		refresh_token: kept.refresh,
	});
	const { access_token: access, error, refresh_token: refresh } = body;
	if (ok && typeof access === "string")
		return { ...kept, access, refresh: typeof refresh === "string" ? refresh : kept.refresh, expires: expiry(body) };
	if (error === "invalid_grant" || error === "invalid_client" || error === "unauthorized_client")
		throw new SignInGone();
	throw new Error("Google didn't renew the sign-in");
}

async function signIn(
	service: BuiltInId,
	client: Client,
	sending: Sending,
	interaction: CredentialInteraction,
): Promise<Credential> {
	const verifier = random();
	const page = (redirect: string, state: string) => signInUrl(service, sending, client.id, redirect, state, verifier);
	return comeBack({ by: "Google", page }, interaction, (code, redirect) =>
		exchange(service, sending, client, code, redirect, verifier, interaction.signal),
	);
}

async function account(service: BuiltInId, access: string, signal?: AbortSignal): Promise<string> {
	const limit = AbortSignal.timeout(REQUEST_MS);
	try {
		const response = await fetch(ACCOUNTS[service].url, {
			headers: { Authorization: `Bearer ${access}` },
			redirect: "error",
			signal: signal ? AbortSignal.any([signal, limit]) : limit,
		});
		const body: unknown = response.ok ? await response.json() : undefined;
		const address = isRecord(body) ? ACCOUNTS[service].read(body) : undefined;
		return typeof address === "string" ? address : "";
	} catch {
		return "";
	}
}

export const google: Provider = { signIn, renew, account };
