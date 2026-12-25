// The last reading of each agent, kept so many pages asking at once start one CLI, and so a read that failed still
// shows what was known.

import { UsageError } from "./cli.ts";
import type { AgentId, AgentUsage } from "./contract.ts";
import type { Limits } from "./parse.ts";

type Kept = { readonly startedAt: number; readonly usage: Promise<AgentUsage>; ended: boolean };

export class Readings {
	readonly #readers: Readonly<Record<AgentId, () => Promise<Limits>>>;
	readonly #now: () => number;
	readonly #kept = new Map<AgentId, Kept>();
	readonly #good = new Map<AgentId, AgentUsage>();

	constructor(readers: Readonly<Record<AgentId, () => Promise<Limits>>>, now: () => number = Date.now) {
		this.#readers = readers;
		this.#now = now;
	}

	/** An agent's limits: the kept reading while it is under way or no older than `maxAge`, else a new one. */
	read(agent: AgentId, maxAge: number): Promise<AgentUsage> {
		const kept = this.#kept.get(agent);
		if (kept !== undefined && (!kept.ended || this.#now() - kept.startedAt < maxAge)) return kept.usage;
		const next: Kept = {
			startedAt: this.#now(),
			usage: this.#readNow(agent).finally(() => {
				next.ended = true;
			}),
			ended: false,
		};
		this.#kept.set(agent, next);
		return next.usage;
	}

	async #readNow(agent: AgentId): Promise<AgentUsage> {
		try {
			const { plan, windows } = await this.#readers[agent]();
			const usage = { agent, windows, readAt: this.#now(), ...(plan === undefined ? {} : { plan }) };
			this.#good.set(agent, usage);
			return usage;
		} catch (error) {
			const problem =
				error instanceof UsageError
					? error.problem
					: ({ kind: "failed", detail: error instanceof Error ? error.message : String(error) } as const);
			// Signed out or gone: what was known is of an account no longer there.
			if (problem.kind !== "failed") this.#good.delete(agent);
			return { ...(this.#good.get(agent) ?? { agent, windows: [] }), problem };
		}
	}
}
