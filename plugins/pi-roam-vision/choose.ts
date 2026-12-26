// Which model looks at pictures when nobody chose one, and what a picture costs.

import type { ModelInfo, ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import type { Looker, ModelRef } from "./contract.ts";

/** A usual look: one picture with its question, and the answer, in tokens. */
const PICTURE = { input: 1_600, output: 500 };

/** What a picture may cost, in dollars, for a model to be chosen automatically. */
export const CEILING = 0.01;

/** Tiers of a model that are cheap because a provider may delay or drop their requests. */
const UNSURE = /(^|[-_/])(spot|flex)($|[-_/])/i;

/** About what one picture costs in dollars; `null` when the price isn't known: providers list such models at zero. */
export function perPicture({ cost }: Pick<ModelInfo, "cost">): number | null {
	const dollars = (PICTURE.input * cost.input + PICTURE.output * cost.output) / 1_000_000;
	return dollars > 0 ? dollars : null;
}

type Candidate = { readonly looker: Looker; readonly at: number };

/**
 * The model that looks, among `rows` (models that can see; the nearest provider last): the `chosen` one, or `null` when
 * it isn't offered. Without one, the dearest model within `CEILING`, since price is the only sign of quality every
 * provider gives; else the cheapest above it; else one without a known price. Equal prices: the nearest provider, then
 * the highest version.
 */
export function chooseLooker(rows: readonly ProviderRows[], chosen: ModelRef | null): Looker | null {
	const all = rows.flatMap(({ provider, name, models }, at) =>
		models.map((info): Candidate => {
			const { model, name: called } = info;
			return { at, looker: { provider, providerName: name, model, name: called, perPicture: perPicture(info) } };
		}),
	);
	if (chosen !== null) {
		const found = all.find(({ looker }) => looker.provider === chosen.provider && looker.model === chosen.model);
		return found?.looker ?? null;
	}
	const sure = all.filter(({ looker }) => !UNSURE.test(looker.model));
	const pool = sure.length > 0 ? sure : all;
	const priced = pool.filter(({ looker }) => looker.perPicture !== null);
	const within = priced.filter(({ looker }) => price(looker) <= CEILING);
	const nearer = (a: Candidate, b: Candidate) =>
		b.at - a.at || b.looker.model.localeCompare(a.looker.model, "en", { numeric: true });
	if (within.length > 0) return first(within, (a, b) => price(b.looker) - price(a.looker) || nearer(a, b));
	if (priced.length > 0) return first(priced, (a, b) => price(a.looker) - price(b.looker) || nearer(a, b));
	return first(pool, (a, b) => b.at - a.at);
}

const price = (looker: Looker) => looker.perPicture ?? 0;

function first(candidates: readonly Candidate[], order: (a: Candidate, b: Candidate) => number): Looker | null {
	return candidates.toSorted(order)[0]?.looker ?? null;
}

/** Whether a model's definition (pi-ai's) says it takes pictures. */
export function takesPictures(definition: unknown): boolean {
	const input = (definition as { readonly input?: unknown } | null)?.input;
	return Array.isArray(input) && input.includes("image");
}
