// Tells this repository's Automations what happens on GitHub, for the automations that wait for it. It runs in Watch's
// loop (`watcher.ts`) and has no clock of its own. Which ones there are, whose they are, what is new and when one runs is
// all kept and decided there, so a read that is lost or done twice changes nothing.

import {
	arr,
	type Context,
	type Ctx,
	method,
	obj,
	type PiRoamPrincipal,
	type PluginName,
	plugin,
	reportError,
	str,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import type { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { Looked, type Trouble, Want } from "./contract.server.ts";
import { readWants } from "./events.ts";
import type { Gh } from "./gh.ts";

const AUTOMATIONS = "edgardo.automations";
/** Its `github.ts`, by its name: it need not be installed. */
const Listeners = plugin(AUTOMATIONS).local("github", {
	version: 1,
	params: {},
	members: {
		/** What the automations that run now wait for. */
		wanted: method(obj({}), arr(obj({ automation: str(), want: Want }))),
		/** All that is there for one of them, as `want` asked for it. */
		looked: method(obj({ automation: str(), want: Want, looked: Looked })),
	},
});
/** Its first version that listens. */
const SINCE = [0, 3, 0];
const PATIENCE = 20_000;

/** How often a repository is read; and the longest pause while it can't be. */
export const EVERY_MS = 5 * 60_000;
const PAUSE_MS = 15 * 60_000;
/** The loop's own turns are a little uneven. */
const EARLY_MS = 5_000;
/** How many repositories are read at once. */
const TOGETHER = 4;
/** So many reads in a row have to fail before it is said; a repository that is gone needs as many. */
const FAILURES = { failed: 2, gone: 3 } as const;

export class RepositoryReader {
	readonly #gh: Gh;
	/** When each repository is read next, and how often in a row that failed. */
	readonly #next = new Map<string, { readonly at: number; readonly failures: number }>();
	constructor(gh: Gh) {
		this.#gh = gh;
	}

	/** Reads what is due and passes it on. `watched`: the pull requests Watch looked at just now. */
	async round(runtime: ServerRuntime, watched: ReadonlySet<string>, context: Context): Promise<void> {
		const row = runtime.plugins.rows().byName(AUTOMATIONS as PluginName);
		if (row === undefined || runtime.excluded().includes(AUTOMATIONS as PluginName)) return;
		if (!isSince(row.manifest?.version ?? "")) return;
		const ask = <T>(act: (root: Ctx<PiRoamPrincipal>) => Promise<T>) =>
			runtime.host.root(act, withAbortSignal(AbortSignal.timeout(PATIENCE), context));
		const wanted = await ask(async (root) => (await root.get(Listeners, {})).wanted({}, root));
		const repositories = [...Map.groupBy(wanted, ({ want }) => repositoryOf(want))];
		for (const known of this.#next.keys()) if (!repositories.some(([key]) => key === known)) this.#next.delete(known);
		const due = repositories.filter(([key]) => (this.#next.get(key)?.at ?? 0) <= Date.now());
		const one = async ([key, all]: (typeof due)[number]) => {
			const before = this.#next.get(key)?.failures ?? 0;
			const answers = await readWants(
				this.#gh,
				all.map(({ want }) => want),
				watched,
				Date.now(),
				context.abortSignal,
			);
			// One of its own may lack its branch: that is no failure of the read.
			const trouble = answers.find((each) => each.trouble !== null && each.trouble.kind !== "noBranch")?.trouble;
			const failures = trouble == null ? 0 : before + 1;
			const wait = trouble?.kind === "limited" ? PAUSE_MS : Math.min(EVERY_MS * Math.max(1, failures), PAUSE_MS);
			this.#next.set(key, { at: Date.now() + wait - EARLY_MS, failures });
			for (const [at, { automation, want }] of all.entries()) {
				const looked = answers[at]!;
				if (looked.trouble !== null && !isSaid(looked.trouble, failures)) {
					if (looked.happened.length === 0) continue;
					looked.trouble = null;
				}
				await ask(async (root) => (await root.get(Listeners, {})).looked({ automation, want, looked }, root));
			}
		};
		await Promise.all(
			Array.from({ length: TOGETHER }, async () => {
				for (let each = due.shift(); each !== undefined; each = due.shift())
					await one(each).catch((error: unknown) => {
						if (context.abortSignal?.aborted !== true)
							reportError("pulls: a repository's news were not passed on; it tries again", error, context);
					});
			}),
		);
	}
}

const isSaid = ({ kind }: Trouble, failures: number) =>
	kind === "failed" || kind === "gone" ? failures >= FAILURES[kind] : true;
const repositoryOf = ({ host, owner, repo }: Want) => `${host}/${owner}/${repo}`.toLowerCase();

export function isSince(version: string): boolean {
	const parts = version.split(/[.-]/, 3).map(Number);
	for (const [index, least] of SINCE.entries()) {
		const part = parts[index] ?? Number.NaN;
		if (part !== least) return part > least;
	}
	return true;
}
