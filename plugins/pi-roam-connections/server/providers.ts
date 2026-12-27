// What Pi needs from whoever a person signs in with.
import type { CredentialInteraction } from "@earendil-works/pi-roam/v1/server/auth";
import type { Client } from "../client.ts";
import type { BuiltInId, ProviderId } from "../services.ts";
import { google } from "./google.ts";

/** What Secrets keeps for a service. */
export interface Credential {
	readonly service: BuiltInId;
	/** The client it was signed in with: only that one can renew it. */
	readonly client: Client;
	readonly refresh: string;
	readonly access: string;
	readonly expires: number;
	/** What the person allowed; older sign-ins don't say. */
	readonly scopes?: readonly string[];
}

/** Whether to ask for sending too: `must` when that is what the person came for. */
export type Sending = "no" | "also" | "must";

export interface Provider {
	signIn(
		service: BuiltInId,
		client: Client,
		sending: Sending,
		interaction: CredentialInteraction,
	): Promise<Credential>;
	/** Throws `SignInGone` when only a person can sign in again. */
	renew(kept: Credential): Promise<Credential>;
	/** The signed-in person's address, `""` when the service doesn't say. */
	account(service: BuiltInId, access: string, signal?: AbortSignal): Promise<string>;
}

export const PROVIDERS: Readonly<Record<ProviderId, Provider>> = { google };
