// Answers kept for a short while, so many rows and pages asking for the same thing ask once.

export class Remembered<T> {
	readonly #ms: number;
	readonly #kept = new Map<string, { readonly until: number; readonly value: Promise<T> }>();

	constructor(ms: number) {
		this.#ms = ms;
	}

	/** The answer kept for `key`, if its time isn't over. */
	kept(key: string): Promise<T> | undefined {
		const kept = this.#kept.get(key);
		return kept !== undefined && kept.until > Date.now() ? kept.value : undefined;
	}

	/** The answer for `key`: the kept one, else (or `fresh`) `read`'s. A failed read is not kept. */
	get(key: string, fresh: boolean, read: () => Promise<T>): Promise<T> {
		const kept = fresh ? undefined : this.kept(key);
		if (kept !== undefined) return kept;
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
