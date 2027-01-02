// Which model writes a title. A person's choice, or the default: Codex's small model where the session has that
// provider, else the chat's own. Nothing else: never a paid provider nobody chose.

import type { Chosen } from "./contract.ts";

/** The default, on the person's OpenAI Codex provider (T3 Code's default too). */
export const DEFAULT_MODEL = "gpt-6-luna";
export const DEFAULT_THINKING = "low";
export const CODEX_KIND = "pi.providers.openai-codex";
/** A harness (Agent harnesses) is a model of a chat, but a request to it starts an agent run. */
export const HARNESS_KIND = "edgardo.harnesses.provider";

export type Held = { readonly thing: string; readonly kind: string };
export type Ref = { readonly provider: string; readonly model: string };
export type Choice = Ref & { readonly thinking: string };

/**
 * The models to try, the first that is there being the one asked. `providers`: the session's, nearest last; `chat`: the
 * chat's own model.
 */
export function choices(chosen: Chosen | null, chat: Ref | undefined, providers: readonly Held[]): readonly Choice[] {
	const kindOf = (provider: string) => providers.find(({ thing }) => thing === provider)?.kind;
	if (chosen !== null) return kindOf(chosen.provider) === HARNESS_KIND ? [] : [chosen];
	const codex = providers.findLast(({ kind }) => kind === CODEX_KIND);
	return [
		...(codex === undefined ? [] : [{ provider: codex.thing, model: DEFAULT_MODEL, thinking: DEFAULT_THINKING }]),
		...(chat === undefined || kindOf(chat.provider) === HARNESS_KIND ? [] : [{ ...chat, thinking: "off" }]),
	];
}
