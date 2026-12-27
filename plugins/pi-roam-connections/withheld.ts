// What Google held back from an answer: it says so in `omittedContent`, beside results that look complete.
import { isRecord } from "./json.ts";

export interface Withheld {
	/** A lower bound; 0 when Google gave no number. */
	readonly count: number;
	readonly reasons: readonly string[];
}

function read(value: unknown, found: { count: number; reasons: Set<string> }[]): void {
	if (Array.isArray(value)) for (const one of value) read(one, found);
	if (!isRecord(value)) return;
	for (const [key, inner] of Object.entries(value)) {
		if (key !== "omittedContent") {
			read(inner, found);
			continue;
		}
		if (!isRecord(inner)) continue;
		const counts = Array.isArray(inner.omittedReasonCounts) ? inner.omittedReasonCounts : [];
		const one = { count: 0, reasons: new Set<string>() };
		for (const item of counts) {
			if (!isRecord(item)) continue;
			one.count += Number(item.count ?? item.omittedCount ?? 0) || 0;
			const reason = item.reason ?? item.omittedReason;
			if (typeof reason === "string") one.reasons.add(reason);
		}
		found.push(one);
	}
}

export function withheldIn(result: Record<string, unknown>): Withheld | undefined {
	const found: { count: number; reasons: Set<string> }[] = [];
	if (result.structuredContent !== undefined) read(result.structuredContent, found);
	else if (Array.isArray(result.content))
		for (const block of result.content)
			if (isRecord(block) && typeof block.text === "string" && block.text.includes('"omittedContent"'))
				try {
					read(JSON.parse(block.text), found);
				} catch {
					// Not JSON after all: text about the word, not Google's note.
				}
	if (found.length === 0) return undefined;
	return {
		count: found.reduce((sum, { count }) => sum + count, 0),
		reasons: [...new Set(found.flatMap(({ reasons }) => [...reasons]))],
	};
}
