import { type Context, withTicks } from "@earendil-works/pi-roam/v1";
import type { ModelProvider, RequestAuth } from "@earendil-works/pi-roam/v1/providers";
import { builtInKindOf } from "@earendil-works/pi-roam/v1/providers";
import type { InterfaceHeld } from "@earendil-works/pi-roam/v1/worker/harness";
import type { VoiceMode } from "./contract.ts";
import type { VoiceSettings } from "./settings.ts";
import { chatgptAccountId } from "./shared/codex-auth/account.ts";
import { isFor, type NeededSignIn, requiredSignIn, SignInNeeded } from "./sign-in.ts";

export type VoiceAuth = {
	providerId: HeldProvider["thing"];
	token: string;
	headers: Headers;
	baseUrl: string;
	accountId?: string;
};

const endpoints = {
	"openai-codex": "https://chatgpt.com/backend-api/codex",
	openai: "https://api.openai.com/v1",
	xai: "https://api.x.ai/v1",
	google: "https://generativelanguage.googleapis.com/v1beta",
};

type HeldProvider = InterfaceHeld<typeof ModelProvider>;

function matches(item: HeldProvider, signIn: NeededSignIn) {
	if (!item.granted.has("use") || item.ref.state.value.kind !== "live") return false;
	const info = item.ref.info.value;
	return (
		// Another plugin's provider can call itself by the same type: its key belongs to its own service.
		item.kind === builtInKindOf(signIn.provider)?.name &&
		info.status === "signedIn" &&
		isFor(signIn, info, item.ref.name.value)
	);
}

// Only send a provider's credential to its own voice service. Chat transport
// headers, environment settings and endpoint overrides do not belong here.
function voiceAuth(
	{ auth, source }: RequestAuth,
	signIn: NeededSignIn,
	sessionId: string,
): Omit<VoiceAuth, "providerId"> {
	const baseUrl = endpoints[signIn.provider];
	const token = auth.apiKey?.trim();
	if (
		!token ||
		(auth.baseUrl !== undefined && auth.baseUrl.replace(/\/+$/, "") !== baseUrl) ||
		(source !== undefined && (source === "OAuth") !== (signIn.method === "oauth"))
	)
		throw new Error("Unexpected voice credential");
	const headers = new Headers();
	if (signIn.provider === "google") {
		if (Object.entries(auth.headers ?? {}).some(([key, value]) => key.toLowerCase() === "authorization" && value))
			throw new Error("Expected a Google API key");
	} else {
		headers.set("authorization", `Bearer ${token}`);
	}
	if (signIn.provider !== "openai-codex") return { token, headers, baseUrl };
	const accountId = chatgptAccountId(token);
	if (!accountId) throw new Error("Missing ChatGPT account ID");
	headers.set("chatgpt-account-id", accountId);
	headers.set("originator", "pi");
	headers.set("x-session-id", sessionId);
	headers.set("user-agent", "pi-voice");
	return { token, headers, baseUrl, accountId };
}

export async function authorizeVoice(
	held: readonly HeldProvider[],
	context: Context,
	settings: VoiceSettings,
	mode: VoiceMode,
	sessionId: string,
	currentProvider?: string,
): Promise<VoiceAuth> {
	context.abortSignal?.throwIfAborted();
	const signIn = requiredSignIn(settings, mode);
	const eligible = held.filter((item) => matches(item, signIn));
	const target = eligible.find((item) => item.thing === currentProvider) ?? eligible.at(-1);
	const use = target && withTicks(target.ref, "use");
	if (!target || !use)
		throw new SignInNeeded(
			`Voice needs a matching ${signIn.label}${signIn.name ? ` named ${signIn.name}` : ""}. Connect it in Settings, Live Voice.`,
		);
	try {
		// Roam refreshes expired OAuth credentials on the server. Never cache the
		// result or borrow a chat model's revision to bypass a configured endpoint.
		const result = await use.authorize({}, context);
		context.abortSignal?.throwIfAborted();
		if (!matches(target, signIn) || !withTicks(target.ref, "use")) throw new Error("Voice sign-in changed");
		return {
			providerId: target.thing,
			...voiceAuth(result, signIn, sessionId),
		};
	} catch {
		context.abortSignal?.throwIfAborted();
		throw new SignInNeeded(
			"Voice could not use the " +
				signIn.label +
				". Check the sign-in in Settings and use a provider without custom configuration.",
		);
	}
}
