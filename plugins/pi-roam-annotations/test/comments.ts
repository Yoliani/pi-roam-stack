// A comment for the tests, about one passage.

import type { Author, Comment } from "../contract.ts";

type Part = { readonly entry?: number; readonly start?: number; readonly quote?: string; readonly author?: Author };

export function commentOf(id: string, text: string, ...parts: readonly Part[]): Comment {
	return {
		id,
		text,
		passages: (parts.length === 0 ? [{}] : parts).map(
			({ entry = 1, start = 0, quote = "the plan", author = { kind: "agent" } }) => ({
				entry,
				author,
				start,
				end: start + quote.length,
				head: quote.slice(0, 60),
				tail: quote.slice(-60),
				quote,
			}),
		),
	};
}
