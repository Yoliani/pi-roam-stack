// Counts per minute, in the server's memory: a restart starts them over, which gives a caller one more minute's worth.

const MINUTE = 60_000;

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
		const count = this.#counts.get(name) ?? 0;
		if (count >= this.#most) return false;
		this.#counts.set(name, count + 1);
		return true;
	}

	/** The seconds until the next minute starts. */
	wait(): number {
		return Math.ceil((MINUTE - (this.#now() % MINUTE)) / 1_000);
	}
}
