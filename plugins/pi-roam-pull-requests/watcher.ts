// Looks at every watched pull request once a minute, whether or not a page is open, and tells its session's agent what is
// new. The repositories an automation listens to are read in the same loop (`listeners.ts`). What was told is kept only once the message is placed: a try again carries the same id, so it is placed once.

import { createHash } from "node:crypto";
import {
	type Context,
	contribute,
	epochNow,
	type FacetHost,
	method,
	obj,
	type PiRoamPrincipal,
	reportError,
	untilAborted,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { gh } from "./gh.ts";
import { RepositoryReader } from "./listeners.ts";
import { pullsPlugin } from "./plugin.ts";
import { keyOf } from "./refs.ts";
import { LinksStore, type WatchRow } from "./store.ts";
import { type News, newsOf, readWatched, wordsOf } from "./watch.ts";

export const Watcher = pullsPlugin.local("watcher", {
	version: 1,
	params: {},
	members: {
		/** Looks at all of them now; answers once each was looked at. */
		round: method(obj({})),
	},
});

const EVERY_MS = 60_000;
/** The longest pause after reads or messages that failed. */
const PAUSE_MS = 15 * 60_000;
/** How many are looked at at once. */
const TOGETHER = 4;
/** How long each try to reach a session may take: one made while its worker starts may never come live. */
const TRIES = [8_000, 20_000, 60_000];

export function serveWatcher(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Watcher, (_params, self) => {
		const store = self.get(LinksStore, {});
		const runtime = self.registry(ServerRuntime);
		const repositories = new RepositoryReader(gh);
		const failures = new Map<string, { readonly times: number; readonly until: number }>();

		const send = async (row: WatchRow, news: News, context: Context): Promise<void> => {
			const ids = [...news.failed, ...news.said].map(({ id }) => id).sort();
			const input = {
				text: wordsOf(row.ref, news),
				author: { kind: "plugin", plugin: pullsPlugin.name, name: "Pull request watch" },
				requestId: createHash("sha256")
					.update(JSON.stringify([row.pull, row.at, ids]))
					.digest("hex"),
			} as const;
			for (const [index, time] of TRIES.entries()) {
				const deadline = AbortSignal.timeout(time);
				try {
					await runtime.value.host.root(
						async (root) => (await root.get(SessionControl, { session: row.session })).send(input, root),
						withAbortSignal(deadline, context),
					);
					return;
				} catch (error) {
					if (!deadline.aborted || context.abortSignal?.aborted === true || index === TRIES.length - 1)
						throw error;
				}
			}
		};

		const look = async (row: WatchRow, context: Context): Promise<void> => {
			const key = `${row.session} ${row.pull} ${row.at}`;
			const failed = failures.get(key);
			if (failed !== undefined && failed.until > Date.now()) return;
			try {
				const now = await readWatched(gh, row.ref, context.abortSignal);
				const { next, news } = newsOf(row.seen, now, row.at, epochNow());
				// Turned off while GitHub was read: nothing is said any more.
				const { session, ref, at } = row;
				if (!now.over && news !== undefined) {
					const still = await store.watched({ session }, context);
					if (!still.includes(keyOf(ref))) return;
					await send(row, news, context);
				}
				if (now.over || news?.last === true) await store.unwatch({ session, ref, at }, context);
				else if (JSON.stringify(next) !== JSON.stringify(row.seen))
					await store.saw({ session, ref, at, seen: next }, context);
				failures.delete(key);
			} catch (error) {
				if (context.abortSignal?.aborted === true) return;
				const times = (failed?.times ?? 0) + 1;
				failures.set(key, { times, until: Date.now() + Math.min(EVERY_MS * 2 ** (times - 1), PAUSE_MS) });
				if (times === 1) reportError(`pulls: the watch of ${row.pull} tries again later`, error, context);
			}
		};

		const round = async (context: Context): Promise<void> => {
			const rows = [...(await store.watches({}, context))];
			// Taken before both reads: what fails in between is told by the watch in its next turn.
			const watched = new Set(rows.map(({ pull }) => pull));
			await Promise.all(
				Array.from({ length: TOGETHER }, async () => {
					for (let row = rows.shift(); row !== undefined; row = rows.shift()) await look(row, context);
				}),
			);
			await repositories.round(runtime.value, watched, context);
		};
		/** One at a time: two would tell the same twice. */
		let last: Promise<void> = Promise.resolve();
		const next = (context: Context) => {
			const mine = last.catch(() => undefined).then(() => round(context));
			last = mine;
			return mine;
		};

		self.onLive(async (ctx) => {
			while (ctx.abortSignal?.aborted !== true) {
				await next(ctx).catch((error: unknown) => {
					if (ctx.abortSignal?.aborted !== true) reportError("pulls: the watches were not read", error, ctx);
				});
				await pause(EVERY_MS, ctx);
			}
		});
		return {
			round: async (_args, ctx) => {
				await next(ctx);
				return null;
			},
		};
	});
	// Held, so it runs by itself.
	contribute(host, pullsPlugin.id("watcher-kept"), (self) => void self.get(Watcher, {}));
}

/** Waits `ms`, or until `context` ends. */
async function pause(ms: number, context: Context): Promise<void> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	await Promise.race([
		new Promise((done) => {
			timer = setTimeout(done, ms);
		}),
		untilAborted(context),
	]).catch(() => undefined);
	clearTimeout(timer);
}
