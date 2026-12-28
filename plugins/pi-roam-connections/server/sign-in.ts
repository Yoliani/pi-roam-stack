// Connecting a service: the person's own client the first time, then the provider's page.
import type { Ctx, JsonValue, PersonId, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import type { CredentialFlow, CredentialInteraction } from "@earendil-works/pi-roam/v1/server/auth";
import type { AccountId } from "../activity.ts";
import type { Added } from "../added.ts";
import { type Client, type OwnApp, readClient, readOwnApp } from "../client.ts";
import { CONNECT_FLOW, type SignInMethod } from "../contract.ts";
import { messages } from "../messages.ts";
import { type BuiltInId, builtIn, type ProviderId, SERVICES, type ServiceId } from "../services.ts";
import { offeredOf } from "./added.ts";
import { SignInProblem } from "./come-back.ts";
import { type AddedCredential, type OfApp, signInAtService } from "./oauth.ts";
import { signInWithApp } from "./own-app.ts";
import type { Pack } from "./packs.ts";
import { type Credential, PROVIDERS } from "./providers.ts";

async function askForClient({ prompt, signal }: CredentialInteraction): Promise<Client> {
	// A secret's question: Pi neither shows nor keeps what comes back.
	const client = readClient(await prompt({ type: "secret", message: "Client file", signal }));
	if (typeof client === "string") throw new SignInProblem(client);
	return client;
}

async function askForKey({ prompt, signal }: CredentialInteraction): Promise<string> {
	const key = (await prompt({ type: "secret", message: "Key", signal })).trim();
	if (!/^[\x21-\x7e]{1,4000}$/.test(key)) throw new SignInProblem("notAKey");
	return key;
}
async function askForApp({ prompt, signal }: CredentialInteraction): Promise<OwnApp> {
	const app = readOwnApp(await prompt({ type: "secret", message: "Client ID", signal }));
	if (typeof app === "string") throw new SignInProblem(app);
	return app;
}
/** What an added service's sign-in needs beyond the service. `kept`: the app of the account, unless there is a new one. */
interface AppOf {
	readonly kept: OwnApp | undefined;
	readonly pack: Pack | undefined;
	/** Whether to ask for sending too. */
	readonly sending: boolean;
}
async function signInAdded(
	{ service, signIn, title, url }: Added,
	{ kept, pack, sending }: AppOf,
	interaction: CredentialInteraction,
): Promise<AddedCredential> {
	if (signIn === "app") {
		const app = kept ?? (await askForApp(interaction));
		const { authorize, sendScopes, token } = pack?.app ?? {};
		const sends = sending && sendScopes !== undefined;
		const scopes = pack?.app && [...pack.app.scopes, ...(sends ? sendScopes : [])];
		const mine = { service, app, ...(sends ? { sends } : {}) };
		if (pack?.app && authorize !== undefined && token !== undefined)
			return {
				...mine,
				tokens: await signInWithApp(
					title,
					{ ...pack.app, scopes: scopes ?? [], authorize, token },
					app,
					interaction,
				),
			};
		const state = await signInAtService(url, interaction, { app, scopes });
		// A service that names what it allowed has the last word.
		const allowed = state.tokens?.scope?.split(" ");
		if (sends && allowed && !sendScopes.every((scope) => allowed.includes(scope)))
			throw new SignInProblem("untickedSend");
		return { ...mine, state };
	}
	if (signIn === "key") return { service, key: await askForKey(interaction) };
	if (signIn === "oauth") {
		const scopes = pack?.scopes && (await offeredOf(url, pack.scopes, interaction.signal));
		return { service, state: await signInAtService(url, interaction, { scopes }) };
	}
	throw new SignInProblem("unfinished");
}

/** What a sign-in is for, as the server wrote it when it started. */
export interface Wanted {
	readonly service: ServiceId;
	readonly person: PersonId;
	/** The account to sign in to again; none: a new one. */
	readonly account?: AccountId;
	/** The service of a new account, when it isn't built in. */
	readonly added?: Added;
}
/** What a finished sign-in brings. `brought`: with a client of the person's own. */
export interface SignedIn {
	readonly wanted: Wanted;
	readonly credential: Credential | AddedCredential;
	readonly brought: boolean;
}

/**
 * `clientOf` finds the provider's client a person signs in with, `sendsAt` whether an account's rules let agents ask to
 * send, `addedOf` the service of an account they added, `appOf` the app of such an account, `packOf` a service's pack.
 */
export const connectSignIn = (
	clientOf: (provider: ProviderId, person: PersonId, ctx: Ctx<PiRoamPrincipal>) => Promise<Client | undefined>,
	sendsAt: (account: AccountId, service: BuiltInId, ctx: Ctx<PiRoamPrincipal>) => Promise<boolean>,
	addedOf: (account: AccountId, ctx: Ctx<PiRoamPrincipal>) => Promise<Added | undefined>,
	appOf: (account: AccountId, ctx: Ctx<PiRoamPrincipal>) => Promise<OfApp | undefined>,
	packOf: (added: Added) => Pack | undefined,
): CredentialFlow => ({
	flow: CONNECT_FLOW,
	failures: "own",
	methods: [
		{ method: "page" satisfies SignInMethod, label: messages.message("signInMethod"), browser: true },
		{ method: "client" satisfies SignInMethod, label: messages.message("clientMethod"), browser: true },
		{ method: "key" satisfies SignInMethod, label: messages.message("keyMethod") },
		{ method: "send" satisfies SignInMethod, label: messages.message("sendMethod"), browser: true },
	],
	run: async (interaction, { method, target, thing }, ctx) => {
		if (thing === null || typeof target !== "string") throw new SignInProblem("unfinished");
		const wanted = JSON.parse(target) as Wanted;
		const done = (credential: Credential | AddedCredential, brought = false) =>
			({ wanted, credential, brought }) satisfies SignedIn as unknown as JsonValue;
		const service = builtIn(wanted.service);
		if (!service) {
			const added = wanted.added ?? (wanted.account && (await addedOf(wanted.account, ctx)));
			if (!added) throw new SignInProblem("unfinished");
			const before = wanted.account ? await appOf(wanted.account, ctx) : undefined;
			const kept = method === "client" ? undefined : before?.app;
			const sending = method === "send" || before?.sends === true;
			return done(await signInAdded(added, { kept, pack: packOf(added), sending }, interaction));
		}
		const { provider } = SERVICES[service];
		const known = method === "client" ? undefined : await clientOf(provider, wanted.person, ctx);
		const client = known ?? (await askForClient(interaction));
		const { account } = wanted;
		const also = account !== undefined && (await sendsAt(account, service, ctx));
		const sending = method === "send" ? "must" : also ? "also" : "no";
		return done(await PROVIDERS[provider].signIn(service, client, sending, interaction), !known);
	},
});
