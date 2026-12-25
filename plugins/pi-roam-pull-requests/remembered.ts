// Answers kept for a short while, so many rows and pages asking for the same thing ask once.

export class Remembered<T> {
	readonly #ms: number;
	readonly #kept = new Map<string, { readonly until: number; readonly value: Promise<T> }>();

	constructor(ms: number) {
		this.#ms = ms;
	}

	has(key: string): boolean {
		return (this.#kept.get(key)?.until ?? 0) > Date.now();
	}

	/** The answer for `key`: the kept one, else (or `fresh`) `read`'s. A failed read is not kept. */
	get(key: string, fresh: boolean, read: () => Promise<T>): Promise<T> {
		const kept = this.#kept.get(key);
		if (kept !== undefined && !fresh && kept.until > Date.now()) return kept.value;
		const now = Date.now();
		for (const [old, { until }] of this.#kept) if (until <= now) this.#kept.delete(old);
		const value = read();
		const entry = { until: now + this.#ms, value };
		this.#kept.set(key, entry);
		value.catch(() => {
			if (this.#kept.get(key) === entry) this.#kept.delete(key);
		});
		return value;
	}
}
