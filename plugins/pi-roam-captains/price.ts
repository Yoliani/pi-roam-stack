// Whether the model a captain's crew works with by default has a price in Pi: a budget can't count work on one without.
// Read from what the page has, never guessed.

import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";

/** The default model's price: it has one; it has none, by the model's name; or it can't be read here. */
export type DefaultPrice =
	| { readonly kind: "priced" }
	| { readonly kind: "none"; readonly model: string }
	| { readonly kind: "unknown" };

/** The price of `choice` among the models `rows` offers; `null`: none is chosen, so a new session takes the first. */
export function priceOf(choice: ModelChoice | null, rows: readonly ProviderRows[]): DefaultPrice {
	// Pi's own rule for that (`firstOffered`): the nearest provider, the last one, with models.
	const provider =
		choice === null
			? rows.findLast(({ models }) => models.length > 0)
			: rows.find((row) => row.provider === choice.provider);
	const model = choice === null ? provider?.models[0] : provider?.models.find((each) => each.model === choice.model);
	if (model === undefined) return { kind: "unknown" };
	const { input, output, cacheRead, cacheWrite } = model.cost;
	return input + output + cacheRead + cacheWrite > 0 ? { kind: "priced" } : { kind: "none", model: model.name };
}
