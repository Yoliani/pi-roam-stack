// Signing in at an added service: on its own page, with Pi registering itself there, all through Pi's own MCP sign-in.
import {
	completeMcpSignIn,
	listenForLoopbackSignIn,
	type McpClientMetadataDocuments,
	type McpOAuthServerStore,
	type McpOAuthState,
	McpSignInCancelledError,
	startMcpSignIn,
	waitForLoopbackSignIn,
} from "@earendil-works/pi-roam/v1/server";
import { type CredentialInteraction, returnPageHtml } from "@earendil-works/pi-roam/v1/server/auth";
import { type OwnApp, RETURN_PORT } from "../client.ts";
import { isRecord } from "../json.ts";
import { portProblem, SignInProblem } from "./come-back.ts";
import { publicFetch } from "./net.ts";
import type { AppTokens } from "./own-app.ts";
import { RECEIVED } from "./return-page.ts";

/** Pi's own description of itself, for services that read one instead of registering it. */
const DOCUMENTS: McpClientMetadataDocuments = {
	baseUrl: "https://pi.dev/oauth",
	listsRedirectUrl: (address) => {
		const { hostname, pathname, protocol } = new URL(address);
		return protocol === "http:" && (hostname === "127.0.0.1" || hostname === "localhost") && pathname === "/callback";
	},
};
export const PI_CLIENT = { clientName: "Pi", clientMetadataDocuments: DOCUMENTS } as const;

/** What Secrets keeps for an added service. `app`: the person's own, which alone can renew the sign-in. */
export type AddedCredential = { readonly service: string } & (
	| { readonly key: string }
	| ({ readonly state: McpOAuthState } & Partial<OfApp>)
	| ({ readonly tokens: AppTokens } & OfApp)
);
export interface OfApp {
	readonly app: OwnApp;
	/** Whether the person let it send too, where that is a permission of its own. */
	readonly sends?: boolean;
}
/** How Pi says who it is: with the person's app, or by itself. */
export const settingsOf = (app: OwnApp | undefined): Parameters<typeof startMcpSignIn>[0]["settings"] =>
	app ? { clientId: app.id, callbackPort: RETURN_PORT, ...(app.secret ? { clientSecret: app.secret } : {}) } : {};

export async function signInAtService(
	url: string,
	{ notify, prompt, signal }: CredentialInteraction,
	/** The person's app, if one is needed, and what to ask for. */
	own: { readonly app?: OwnApp; readonly scopes?: readonly string[] | undefined } = {},
): Promise<McpOAuthState> {
	let state: McpOAuthState | undefined;
	const store: McpOAuthServerStore = {
		load: () => (state ? structuredClone(state) : undefined),
		save: (next) => {
			state = structuredClone(next);
		},
		withRefreshLock: (work) => work(),
	};
	const scope = own.scopes?.join(" ");
	const settings = { ...settingsOf(own.app), ...(scope ? { scope } : {}) };
	const client = { serverUrl: url, store, settings, ...PI_CLIENT };
	// Pi's client starts over when an app isn't accepted, and that hides why.
	let refused = false;
	const watching: typeof publicFetch = async (...asked) => {
		const response = await publicFetch(...asked);
		if (own.app && (response.status === 400 || response.status === 401)) {
			const said: unknown = await response
				.clone()
				.json()
				.catch(() => undefined);
			if (isRecord(said) && /^(invalid|unauthorized)_client$/.test(String(said.error))) refused = true;
		}
		return response;
	};
	const { callback, redirectUrl } = await listenForLoopbackSignIn({
		...client,
		renderPage: ({ ok }) => (ok ? RECEIVED : returnPageHtml("failed")),
	}).catch((error: unknown) => {
		throw portProblem(error);
	});
	try {
		const options = { ...client, redirectUrl, signal, fetch: watching };
		const authorization = await startMcpSignIn(options);
		if (authorization.kind === "redirect") {
			// The person's browser opens it: a web page, nothing else.
			if (URL.parse(authorization.authorizationUrl)?.protocol !== "https:") throw new SignInProblem("unfinished");
			notify({
				type: "auth_url",
				url: authorization.authorizationUrl,
				instructions: "Sign in on the service's page, then come back to Pi.",
			});
			const response = await waitForLoopbackSignIn({
				callback,
				authorization,
				promptForRedirectUrl: (until) =>
					prompt({
						type: "manual_code",
						message: "If the page can't be opened after signing in, paste its address here.",
						placeholder: authorization.redirectUrl,
						signal: until,
					}),
				signal,
			});
			notify({ type: "progress", message: "Finishing signing in…" });
			await completeMcpSignIn({ ...options, authorization, response });
		}
	} catch (error) {
		// Never the service's own words: they may repeat what was sent.
		if (error instanceof SignInProblem) throw error;
		if (error instanceof McpSignInCancelledError) throw new SignInProblem("stopped");
		throw new SignInProblem(refused ? "wrongApp" : "unfinished");
	} finally {
		await callback.close();
	}
	const kept = await store.load();
	if (!kept?.tokens) throw new SignInProblem("unfinished");
	return kept;
}
