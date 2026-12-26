// Which of Pi's own sign-ins calls and dictation need. The worker looks for it (`auth.ts`), the settings show it.
import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelProviderInfo, SignInMethod } from "@earendil-works/pi-roam/v1/providers";
import type { VoiceMode } from "./contract.ts";
import type { VoiceSettings } from "./settings.ts";

export type NeededSignIn = {
	/** The model provider's type in Pi, whose built-in kind it must be. */
	provider: "openai-codex" | "openai" | "xai" | "google";
	method: SignInMethod;
	/** In English, for errors from the worker. */
	label: string;
	/** Only the model provider with this name. */
	name?: string;
};

export function requiredSignIn(settings: VoiceSettings, mode: VoiceMode): NeededSignIn {
	switch (settings.provider) {
		case "gemini":
			return { provider: "google", method: "api_key", label: "Google AI Studio API key" };
		case "grok":
			return {
				provider: "xai",
				method: settings.grok.access,
				label: settings.grok.access === "oauth" ? "xAI OAuth login" : "xAI API key",
			};
		case "openai": {
			if (mode === "dictation" || settings.openai.model === "codex-live-1.1")
				return { provider: "openai-codex", method: "oauth", label: "OpenAI Codex OAuth login" };
			const name = settings.openai.apiProvider;
			return {
				provider: "openai",
				method: "api_key",
				label: "OpenAI API key",
				...(name === "openai" ? {} : { name }),
			};
		}
	}
}

/** Every sign-in `settings` need, each once: OpenAI's API models take a key for calls and the Codex login to dictate. */
export function neededSignIns(settings: VoiceSettings): { signIn: NeededSignIn; uses: "both" | VoiceMode }[] {
	const call = requiredSignIn(settings, "call");
	const dictation = requiredSignIn(settings, "dictation");
	return call.provider === dictation.provider
		? [{ signIn: call, uses: "both" }]
		: [
				{ signIn: call, uses: "call" },
				{ signIn: dictation, uses: "dictation" },
			];
}

/** Whether a model provider called `name` is the one `signIn` names, signed in or not. */
export function isFor(signIn: NeededSignIn, info: ModelProviderInfo, name: string) {
	return (
		info.providerType === signIn.provider &&
		info.method === signIn.method &&
		(signIn.name === undefined || name === signIn.name)
	);
}

type Listed = { thing: ThingId; name: string; from: WorkspaceId | null; info: ModelProviderInfo };

/**
 * How `signIn` stands among the model providers a person sees at a place, nearest last. `reach`: those the agents
 * there may use, and whether that list is whole.
 */
export function connection(
	signIn: NeededSignIn,
	listed: readonly Listed[],
	reach: { complete: boolean; providers: readonly ThingId[] },
) {
	// The nearest first: it is the one a call takes.
	const own = listed.filter(({ info, name }) => isFor(signIn, info, name)).reverse();
	const signedIn = own.filter(({ info }) => info.status === "signedIn");
	const usable = signedIn.find(({ thing }) => reach.providers.includes(thing));
	if (usable) return at("connected", usable);
	// A new one is listed for agents only once its models are in.
	if (!reach.complete) return { kind: "loading" } as const;
	const [unshared] = signedIn;
	if (unshared) return at("notShared", unshared);
	const [ended] = own;
	return ended ? at("again", ended) : ({ kind: "missing" } as const);
}
function at<const K extends string>(kind: K, { thing, name, from, info }: Listed) {
	return { kind, thing, from, name: name || info.providerName };
}

/** A call or dictation that a sign-in would mend: the page then leads to the settings. */
export class SignInNeeded extends Error {}
