// Calls to personal accounts that wait for their owner's answer. When somebody else comes into the chat meanwhile, the
// agent loses the tool and the call never comes back: its line ends here.
import {
	type Context,
	type Ctx,
	type PersonId,
	type SessionId,
	until,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import type { CallId } from "../activity.ts";
import { Alone } from "./alone.ts";
import { Log } from "./log.ts";

export class OpenCalls {
	readonly #open = new Map<CallId, AbortController>();

	/** Watches `line` until it is over or `live` ends. */
	watch(line: CallId, session: SessionId, owner: PersonId, live: Ctx): void {
		if (this.#open.has(line)) return;
		const over = new AbortController();
		this.#open.set(line, over);
		const signals = live.abortSignal ? [live.abortSignal, over.signal] : [over.signal];
		void this.#follow(line, session, owner, live, withAbortSignal(AbortSignal.any(signals), live))
			.catch(() => undefined)
			.finally(() => this.#open.get(line) === over && this.#open.delete(line));
	}
	over(line: CallId): void {
		this.#open.get(line)?.abort();
		this.#open.delete(line);
	}

	async #follow(line: CallId, session: SessionId, owner: PersonId, live: Ctx, context: Context): Promise<void> {
		const alone = await live.get(Alone, { session });
		const log = await live.get(Log, {});
		for (;;) {
			await until(alone.person, (person) => person !== owner, context);
			// It is also nobody while the list isn't there yet: only what is read anew counts.
			if ((await alone.now({}, context)) !== owner) break;
			await until(alone.person, (person) => person === owner, context);
		}
		for (const from of ["asked", "service"] as const)
			await log.move({ line, from, to: "refused", rule: "never", by: "others" }, context);
	}
}
