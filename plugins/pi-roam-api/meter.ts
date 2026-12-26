// Counts per minute, in the server's memory: a restart starts them over, which gives a caller one more minute's worth.

const MINUTE = 60_000;

/** The most names counted apart in a minute; those that come after share one count. */
export const NAMES_MAX = 1_000;

/** Counts what each name did in the current minute. */
export class Meter {
	readonly #most: number;
	readonly #now: () => number;
	#minute = 0;
	#counts = new Map<string, number>();

	constructor(most: number, now: () => number = Date.now) {
		this.#most = most;
		this.#now = now;
	}

	/** Counts one more for `name`; `false` when it had all of this minute's already. */
	take(name: string): boolean {
		const minute = Math.floor(this.#now() / MINUTE);
		if (minute !== this.#minute) {
			this.#minute = minute;
			this.#counts = new Map();
		}
		const counted = this.#counts.has(name) || this.#counts.size < NAMES_MAX ? name : OTHERS;
		const count = this.#counts.get(counted) ?? 0;
		if (count >= this.#most) return false;
		this.#counts.set(counted, count + 1);
		return true;
	}

	/** The seconds until the next minute starts. */
	wait(): number {
		return Math.ceil((MINUTE - (this.#now() % MINUTE)) / 1_000);
	}
}

/** No name: neither a key's id nor an address has a space. */
const OTHERS = "all others";
