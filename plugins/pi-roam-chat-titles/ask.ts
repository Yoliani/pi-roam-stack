// One request to the model that writes the title, beside the chat: nothing of it enters the conversation.
// A session's worker knows only the models its conversations use. For another one the request is made as Pi makes one of
// another plugin's provider: the model's definition, the provider's request code and the auth its `authorize` gives the
// session's agents, for this request alone. No key is kept.

import {
	type Provider as ApiProvider,
	type Context,
	type KindName,
	uuidv7,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { type ModelProvider, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import {
	type Api,
	type AssistantMessage,
	clampThinkingLevel,
	cleanupSessionResources,
	createModels,
	type Model,
	type Models,
	type ModelThinkingLevel,
	PI_ATTRIBUTION,
	type WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import type { InterfaceHeld } from "@earendil-works/pi-roam/v1/worker/harness";
import type { Choice } from "./choose.ts";
import { SYSTEM } from "./text.ts";

export type Provider = InterfaceHeld<typeof ModelProvider>;
export type RequestCode = { load(): Promise<ApiProvider> };

export type Sources = {
	readonly host: WorkerRuntime["host"];
	readonly workspace: WorkspaceId;
	readonly providers: readonly Provider[];
	readonly code: (kind: KindName) => RequestCode | undefined;
	/** The session's own models. */
	readonly models: Models;
};

export type Writer = { readonly choice: Choice; readonly model: Model<Api>; readonly models: Models };

/** Room for a model that thinks before a few words. */
const MAX_TOKENS = 2_000;
const TIMEOUT_MS = 30_000;

/** The first of `choices` this session can ask; `undefined`: none. */
export async function writer(
	choices: readonly Choice[],
	sources: Sources,
	context: Context,
): Promise<Writer | undefined> {
	for (const choice of choices) {
		try {
			return { choice, ...(await requester(choice, sources, context)) };
		} catch {
			context.abortSignal?.throwIfAborted();
			// Not offered here, or only a conversation's own requests can use it: the next.
		}
	}
	return undefined;
}

async function requester(
	{ provider, model }: Choice,
	sources: Sources,
	context: Context,
): Promise<{ readonly model: Model<Api>; readonly models: Models }> {
	const known = sources.models.getModel(provider, model);
	if (known !== undefined) return { model: known, models: sources.models };
	const held = sources.providers.find(({ thing }) => thing === provider);
	const code = held === undefined ? undefined : sources.code(held.kind);
	const authorize = held?.ref.authorize;
	if (held === undefined || code === undefined || authorize === undefined)
		throw new Error("this session's agents may not use its provider");
	const definition = await sources.host.root(async (ctx) => {
		const list = await ctx.get(SessionModels, { workspace: sources.workspace, agents: "own" });
		return list.definition!({ provider: held.thing, model: model as never }, ctx);
	}, context);
	// pi-ai's model, as its provider's kind defines it (`unknown` in the contract).
	const defined = { ...(definition as Model<Api>), provider };
	const auth = await authorize({}, context);
	const api = await code.load();
	const models = createModels({ identity: { attribution: PI_ATTRIBUTION, client: "pi-roam" } });
	models.setProvider({
		id: provider,
		name: provider,
		auth: { apiKey: { name: provider, resolve: async () => auth } },
		getModels: () => [defined],
		// The request code checks for its own provider's id.
		stream: (each, transcript, options) => api.stream({ ...each, provider: api.id }, transcript, options),
		streamSimple: (each, transcript, options) => api.streamSimple({ ...each, provider: api.id }, transcript, options),
	});
	return { model: defined, models };
}

/** The model's answer to `content`, whatever way it ended. Throws only when the request couldn't be made. */
export async function request({ choice, model, models }: Writer, content: string, context: Context) {
	const timeout = AbortSignal.timeout(TIMEOUT_MS);
	const signal = context.abortSignal === undefined ? timeout : AbortSignal.any([context.abortSignal, timeout]);
	const level = clampThinkingLevel(model, choice.thinking as ModelThinkingLevel);
	// Some providers refuse a request without one. A fresh one links the request to no chat.
	const sessionId = uuidv7();
	const answer: AssistantMessage = await (async () => {
		try {
			return await models.completeSimple(
				model,
				{ systemPrompt: SYSTEM, messages: [{ role: "user", content, timestamp: Date.now() }] },
				{
					sessionId,
					signal,
					maxTokens: Math.min(MAX_TOKENS, model.maxTokens),
					cacheRetention: "none",
					transport: "sse",
					...(level === "off" ? {} : { reasoning: level }),
				},
			);
		} finally {
			cleanupSessionResources(sessionId);
		}
	})();
	withAbortSignal(signal, context).abortSignal?.throwIfAborted();
	return {
		usage: answer.usage,
		// An answer cut short or failed is no title.
		text:
			answer.stopReason === "stop"
				? answer.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n")
				: undefined,
	};
}
