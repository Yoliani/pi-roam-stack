// What a crew session spent, told to its captain's crew thing. Only the session's own worker can read it: Durable's
// ledger of every model response and paid tool result in all of the session's conversations, its subagents' too, in
// dollars at the models' list prices. The whole sum is told each time, so one lost on the way is made up by the next,
// and telling one twice counts nothing twice.

import { AssistantEntry, BACKGROUND_CONTEXT, reportError } from "@earendil-works/pi-roam/v1";
import { GenerationTask, hook, type UsageState, type WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { getThingWith, type OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { type CrewId, CrewKind } from "./contract.ts";

/** At most one telling in so many ms during a run: many short steps don't send one each. */
const APART = 2_000;

/** The waits before each next try while the server can't take it, in ms; the next step or run starts them anew. */
const RETRIES = [2_000, 10_000, 30_000, 120_000];

/**
 * Tells what this session spent as it changes: `tell` whenever it may have. With `now` it waits for nothing: after a
 * run the worker may stop itself any moment.
 */
export type Teller = {
	readonly tell: (now?: boolean) => void;
	/** An answer cost nothing: its model has no price, also when its provider counted no tokens for the ledger. */
	readonly free: () => void;
};

/** The teller of the session on worker `host` whose harness is `harness`, to crew thing `crew`. */
export function spendingTeller(
	crew: CrewId,
	harness: { readonly value: OpenHarness | undefined },
	host: WorkerRuntime["host"],
): Teller {
	let asked = false;
	let telling = false;
	let last: string | undefined;
	let urgent = false;
	let free = false;
	/** Ends the wait under way. */
	let hurry = () => {};
	const pause = (ms: number) =>
		new Promise<void>((done) => {
			const timer = setTimeout(done, ms);
			hurry = () => {
				clearTimeout(timer);
				done();
			};
		});
	const run = async () => {
		let failed = 0;
		while (asked) {
			asked = false;
			urgent = false;
			const open = harness.value;
			if (open === undefined || open.closing) return;
			try {
				const sum = sumOf(await open.durable.usage(BACKGROUND_CONTEXT));
				const spent = { ...sum, unpriced: sum.unpriced || free };
				const now = JSON.stringify(spent);
				if (now !== last)
					await host.root(
						async (ctx) => (await getThingWith(CrewKind, crew, "work", ctx)).tellSpent(spent, ctx),
						BACKGROUND_CONTEXT,
					);
				last = now;
				failed = 0;
				if (!urgent) await pause(APART);
			} catch (error) {
				if (harness.value !== open || open.closing) return;
				const wait = RETRIES[failed++];
				if (wait === undefined) {
					reportError("captains: what a crew session spent was not told", error, BACKGROUND_CONTEXT);
					return;
				}
				asked = true;
				await pause(wait);
			}
		}
	};
	const teller: Teller = {
		free: () => {
			if (free) return;
			free = true;
			teller.tell(true);
		},
		tell: (now = false) => {
			asked = true;
			if (now) {
				urgent = true;
				hurry();
			}
			if (telling) return;
			telling = true;
			// In a context of its own: the hook that asks is over long before.
			void run().finally(() => {
				telling = false;
			});
		},
	};
	return teller;
}

/** The hooks that tell it: after each round of tools and each run, of any conversation of the session. */
export function spendingHooks({ tell, free }: Teller) {
	return [
		hook(GenerationTask, {
			afterTools: () => {
				tell();
				return undefined;
			},
			onRunEnd: async (end, api, context) => {
				tell(true);
				if (end.kind !== "answered") return;
				const message = (await api.entry(AssistantEntry, end.answer, context))?.model?.[0];
				if (message?.role === "assistant" && message.usage.cost.total === 0) free();
			},
		}),
	];
}

/** All `usage` holds, in dollars; `unpriced`: a model took tokens at no price, one Pi knows none for or a free one. */
export function sumOf({ models, tools }: Pick<UsageState, "models" | "tools">) {
	let dollars = 0;
	for (const usage of [...Object.values(models), ...Object.values(tools)]) dollars += usage.cost.total;
	const unpriced = Object.values(models).some(
		({ cost, input, output, cacheRead, cacheWrite }) =>
			cost.total === 0 && input + output + cacheRead + cacheWrite > 0,
	);
	return { dollars: Math.max(0, dollars), unpriced };
}
