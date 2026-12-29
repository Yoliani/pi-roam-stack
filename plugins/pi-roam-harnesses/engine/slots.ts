// How many harnesses work at once in a session: a turn takes a place, and one without waits for it, first come first
// served. No limit is `Infinity`.

export class Slots {
	readonly #held = new Set<unknown>();
	readonly #waiting: { readonly who: unknown; readonly limit: number; enter(): void }[] = [];

	/** Whether `who` has to wait for a place among `limit`. */
	isFull(who: unknown, limit: number): boolean {
		return !this.#held.has(who) && (this.#held.size >= limit || this.#waiting.length > 0);
	}

	/** Takes a place for `who`, waiting for one while there is none; the same one while it has it. */
	async take(who: unknown, limit: number, signal: AbortSignal | undefined): Promise<void> {
		signal?.throwIfAborted();
		if (!this.isFull(who, limit)) {
			this.#held.add(who);
			return;
		}
		await new Promise<void>((resolve, reject) => {
			const leave = () => {
				this.#waiting.splice(this.#waiting.indexOf(one), 1);
				this.#next();
				reject(signal?.reason);
			};
			const one = {
				who,
				limit,
				enter: () => {
					signal?.removeEventListener("abort", leave);
					resolve();
				},
			};
			this.#waiting.push(one);
			signal?.addEventListener("abort", leave, { once: true });
		});
	}

	give(who: unknown): void {
		if (this.#held.delete(who)) this.#next();
	}

	#next(): void {
		for (
			let first = this.#waiting[0];
			first !== undefined && this.#held.size < first.limit;
			first = this.#waiting[0]
		) {
			this.#waiting.shift();
			this.#held.add(first.who);
			first.enter();
		}
	}
}
