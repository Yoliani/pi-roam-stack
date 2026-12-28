// What archives and restores, for as long as the server runs. Everything goes through one queue, a session at a time:
// the last look starts a session's worker, and its archive ends that again, so a long list never has more than one
// started for it. A session is judged twice, as its list was made and right before its archive, and left wherever that
// isn't plainly right. Both are done as the person it is for.

import {
	ArchivedPlace,
	arr,
	type Context,
	type Ctx,
	contribute,
	type EpochMs,
	epochNow,
	type FacetHost,
	int,
	isChordError,
	method,
	obj,
	oneOf,
	PersonId,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
	SessionId as SessionIdSchema,
	until,
	untilAborted,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { onWorker } from "./control.ts";
import { asPerson, type Judge, judged, type Root, type Seen, sessionNow, sessionsIn } from "./facts.ts";
import { Batch, type By, Job, LastLook, MANY, Pick, type Rule, type RuleTerms } from "./own.ts";
import { tidyPlugin } from "./plugin.ts";
import { beyond, inOrder, isStill, type Reason } from "./reasons.ts";
import { snoozesOn } from "./snoozes.ts";
import { TidyStore } from "./store.ts";
import { runningTerminals } from "./terminals.ts";
import { timersOf } from "./timers.ts";

/** A person's work under way, or done last. */
const PersonJob = obj({ person: PersonId, job: Job });

export const Engine = tidyPlugin.local("engine", {
	version: 1,
	params: {},
	members: {
		jobs: arr(PersonJob),
		/** Archives `picks` for `person` in the background; refused while something is being archived for them. */
		start: method(
			obj({ person: PersonId, batch: Batch, by: oneOf("hand", "agent"), picks: arr(Pick, { min: 1, max: MANY }) }),
			obj({ started: oneOf("yes", "busy") }),
		),
		restore: method(
			obj({ person: PersonId, sessions: arr(SessionIdSchema) }),
			obj({ restored: arr(SessionIdSchema), refused: int() }),
		),
		/** Looks after every rule now, as the timer does each hour. */
		look: method(obj({})),
		/** The same, soon and in the background: a rule was just turned on. */
		lookSoon: method(obj({})),
	},
});

/** How often the rules are looked after, in ms, and how long after a start the first time. */
const EVERY = 60 * 60_000;
const FIRST = 2 * 60_000;

/**
 * How far the time of a session nobody wrote in may move by itself, in ms: its worker's first start says when it was
 * made a little otherwise than its place did. What is really new works or answers too.
 */
const SETTLES = 1_000;

/** What of a session's reasons only its transcript says: remembered while nothing is new in it. */
const SAID: ReadonlySet<Reason> = new Set(["wakes", "terminal", "question"]);

type Outcome = { readonly kind: "archived" } | { readonly kind: "gone" } | Left;
type Left = { readonly kind: "left"; readonly why: readonly Reason[]; readonly failed: boolean };
const left = (why: readonly Reason[], failed = false): Left => ({ kind: "left", why, failed });

export function serveEngine(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Engine, (_params, self) => {
		const store = self.get(TidyStore, {});
		const runtime = self.registry(ServerRuntime);
		const machines = self.registry(MachineConnections);
		const jobs = self.writable<{ person: PersonId; job: Job }[]>([]);
		let life: Context | undefined;
		const timer = self.open(
			async () => ({ handle: undefined as ReturnType<typeof setTimeout> | undefined }),
			(slot) => clearTimeout(slot.handle),
		);
		const judge = (): Judge => judgeOf(runtime.value, machines.value, store);

		const set = (person: PersonId, job: Job) =>
			jobs.set([...jobs.value.filter((each) => each.person !== person), { person, job }]);

		/** What the last look finds in `seen`, on its worker; remembered. */
		const lastLook = async ({ session, touchedAt, answeredAt }: Seen, context: Context): Promise<Reason[]> => {
			const { why, machines: works } = await onWorker(
				runtime.value.host,
				LastLook,
				{ session },
				context,
				(look, root) => look.look({}, root),
			);
			await store.learn(
				{ session, touchedAt, answeredAt: answeredAt as EpochMs, why: why.filter((reason) => SAID.has(reason)) },
				context,
			);
			const running = await runtime.value.host.root(
				(root) => runningTerminals(machines.value, false, root),
				context,
			);
			const found = [...why];
			for (const [machine, there] of running) {
				if (there?.has(session) === true) found.push("terminal");
				// It works there, and what runs there can't be told now. Of another machine that can't be asked, nothing says so.
				if (there === undefined && works.includes(machine)) found.push("unsure");
			}
			return inOrder(found);
		};

		/**
		 * Archives `session` for `person` unless something they didn't accept keeps it; `still`: whether it is at rest long
		 * enough, asked again right before.
		 */
		const archiveOne = async (
			person: PersonId,
			{ session, accepted }: Pick,
			how: { readonly by: By; readonly batch: string; readonly still?: (seen: Seen) => boolean },
			context: Context,
		): Promise<Outcome> => {
			/** What keeps it now: nothing, or why it is left; `undefined`: it isn't there any more. */
			const now = () =>
				asPerson(runtime.value.host, person, context, async (ctx) => {
					const seen = await sessionNow(session, ctx);
					if (seen === undefined) return undefined;
					const [found] = await judged([seen], person, judge(), ctx);
					const why = how.still?.(seen) === false ? inOrder([...found!.why, "recent"]) : found!.why;
					return { seen, against: beyond(why, accepted) };
				});
			const before = await now();
			if (before === undefined) return { kind: "gone" };
			if (before.against.length > 0) return left(before.against);
			const against = beyond(await lastLook(before.seen, context), accepted);
			if (against.length > 0) return left(against);
			// The look took a moment, in which somebody may have come back to it.
			const again = await now();
			if (again === undefined) return { kind: "gone" };
			const { seen } = again;
			if (again.against.length > 0) return left(again.against);
			const moved = Math.abs(seen.touchedAt - before.seen.touchedAt) > SETTLES;
			if (moved || seen.answeredAt !== before.seen.answeredAt) return left(["recent"]);
			const at = epochNow();
			const { by, batch } = how;
			const idle = Math.max(0, at - seen.touchedAt);
			await store.begin({ person, session, at, name: seen.name, place: seen.place, by, batch, idle }, context);
			let failure: { readonly error: unknown } | undefined;
			try {
				await setArchived(runtime.value.host, person, session, seen.place, true, context);
			} catch (error) {
				// The server closes: the next start says how it ended.
				if (context.abortSignal?.aborted === true) throw error;
				failure = { error };
			}
			const done = failure === undefined || (await isArchived(runtime.value.host, session, context));
			await store.settle({ person, session, at, done }, context);
			if (!done) throw failure?.error;
			return { kind: "archived" };
		};

		let queue = Promise.resolve();
		/** Runs `work` once all before it is over. */
		const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
			const mine = queue.then(work);
			queue = mine.then(
				() => undefined,
				() => undefined,
			);
			return mine;
		};

		/** Archives `picks`, saying after each how far it is; answers how many. */
		const archiveAll = async (
			person: PersonId,
			picks: readonly Pick[],
			names: ReadonlyMap<string, string>,
			how: Parameters<typeof archiveOne>[2],
			tell: (job: Omit<Job, "batch" | "total">) => void,
			context: Context,
		): Promise<number> => {
			let archived = 0;
			let looked = 0;
			const leaves: Job["left"] = [];
			for (const pick of picks) {
				let outcome: Outcome;
				try {
					outcome = await archiveOne(person, pick, how, context);
				} catch (error) {
					if (context.abortSignal?.aborted === true) throw error;
					reportError(`tidy: session ${pick.session} was not archived`, error, context);
					outcome = left([], true);
				}
				looked++;
				if (outcome.kind === "archived") archived++;
				if (outcome.kind === "left")
					leaves.push({
						session: pick.session,
						name: names.get(pick.session) ?? "",
						why: [...outcome.why],
						failed: outcome.failed,
					});
				tell({ archived, looked, left: [...leaves], over: false });
			}
			tell({ archived, looked, left: [...leaves], over: true });
			return archived;
		};

		/** Looks after the rule of `person`: what came or came back since begins its days now, what is still goes. */
		const lookAfter = async (person: PersonId, terms: RuleTerms, context: Context): Promise<void> => {
			const now = epochNow();
			let archived = 0;
			let trouble: Rule["trouble"] = "";
			try {
				const snoozes = await runtime.value.host.root((root) => snoozesOn(runtime.value, root), context);
				if (snoozes === "unknown") trouble = "snoozes";
				const { candidates, came, gone } = await asPerson(runtime.value.host, person, context, async (ctx) => {
					const all = await inPlaces(terms, ctx);
					const since = new Map((await store.since({ person }, ctx)).map((row) => [row.session, row.since]));
					const there = new Set(all.map(({ session }) => session));
					// One snoozed, or back and not opened, has all its days before it again: they count from its last look so.
					const isAway = ({ snooze }: Seen) => snoozes === "known" && snooze !== undefined;
					const came = all
						.filter((each) => !since.has(each.session) || isAway(each))
						.map(({ session }) => session);
					const gone = [...since.keys()].filter((session) => !there.has(session));
					const old = all.filter(({ session, touchedAt }) => {
						const from = since.get(session);
						return from !== undefined && isStill(touchedAt, from, terms.days, now);
					});
					return { candidates: await judged(old, person, judge(), ctx), came, gone };
				});
				await store.notice({ person, came, gone, now }, context);
				const { silent } = await runtime.value.host.root((root) => timersOf([], runtime.value, root), context);
				if (silent.length > 0) trouble = "unsure";
				const free = candidates.filter(({ why }) => why.length === 0);
				const names = new Map(free.map(({ session, name }) => [session as string, name]));
				const since = new Map((await store.since({ person }, context)).map((row) => [row.session, row.since]));
				const isOnStill = async () => (await store.rule({ person }, context))?.isOn === true;
				for (const { session } of free) {
					// Turned off meanwhile: nothing more goes.
					if (!(await isOnStill())) return;
					archived += await archiveAll(
						person,
						[{ session, accepted: [] }],
						names,
						{
							by: "rule",
							batch: `rule:${now}`,
							still: ({ touchedAt }) => isStill(touchedAt, since.get(session) ?? now, terms.days, epochNow()),
						},
						() => undefined,
						context,
					);
				}
			} catch (error) {
				if (context.abortSignal?.aborted === true) throw error;
				reportError(`tidy: the rule of ${person} could not be looked after`, error, context);
				trouble = "failed";
			}
			await store.looked({ person, now, archived, trouble }, context);
		};

		const lookAround = (context: Context) =>
			inTurn(async () => {
				for (const { person, days, places } of await store.rulesOn({}, context))
					await lookAfter(person, { days, places }, context);
			});

		const arm = (wait: number) => {
			clearTimeout(timer.value.handle);
			const context = life;
			if (context === undefined) return;
			timer.value.handle = setTimeout(() => {
				void lookAround(context)
					.catch((error) => {
						if (context.abortSignal?.aborted !== true) reportError("tidy: the rules", error, context);
					})
					.finally(() => arm(EVERY));
			}, wait);
		};

		self.onLive(async (ctx) => {
			life = ctx;
			// Pi stopped in the middle of these: archived or not, they aren't tried again.
			for (const { person, session, at } of await store.unsettled({}, ctx))
				await store.settle({ person, session, at, done: await isArchived(runtime.value.host, session, ctx) }, ctx);
			arm(FIRST);
			await untilAborted(ctx).finally(() => {
				life = undefined;
			});
		});

		return {
			jobs: self.derive([jobs], ([now]) => now),
			start: async ({ person, batch, by, picks }, ctx) => {
				const context = life;
				const before = jobs.value.find((each) => each.person === person)?.job;
				// Pressed twice, or the page was loaded anew: it is on its way already.
				if (before?.batch === batch) return { started: "yes" as const };
				if (context === undefined || before?.over === false) return { started: "busy" as const };
				const total = picks.length;
				set(person, { batch, total, looked: 0, archived: 0, left: [], over: false });
				let names: ReadonlyMap<string, string>;
				try {
					names = await asPerson(runtime.value.host, person, ctx, async (own) => {
						const scope = { kind: "sessions", sessions: picks.map(({ session }) => session) } as const;
						return new Map((await sessionsIn(scope, own)).map(({ session, name }) => [session as string, name]));
					});
				} catch (error) {
					set(person, { batch: "", total, looked: 0, archived: 0, left: [], over: true });
					throw error;
				}
				void inTurn(() =>
					archiveAll(person, picks, names, { by, batch }, (job) => set(person, { batch, total, ...job }), context),
				).catch((error) => {
					if (context.abortSignal?.aborted !== true) reportError("tidy: a list to archive", error, context);
				});
				return { started: "yes" as const };
			},
			restore: async ({ person, sessions }, ctx) => {
				const restored: SessionId[] = [];
				let refused = 0;
				for (const session of sessions) {
					// Restored by somebody already: nothing to do, and nothing went wrong.
					if (!(await isArchived(runtime.value.host, session, ctx))) {
						restored.push(session);
						continue;
					}
					try {
						const place = await asPerson(runtime.value.host, person, ctx, async (own) => {
							// Cast: a session is a workspace, by the same id.
							const at = await own.get(ArchivedPlace, { workspace: session as string as WorkspaceId });
							return until(at.parent, () => true, own);
						});
						await setArchived(runtime.value.host, person, session, place, false, ctx);
						restored.push(session);
					} catch (error) {
						if (ctx.abortSignal?.aborted === true) throw error;
						if (!isChordError(error, "forbidden")) reportError(`tidy: restoring ${session}`, error, ctx);
						refused++;
					}
				}
				await store.restored({ person, sessions: restored, now: epochNow() }, ctx);
				return { restored, refused };
			},
			look: async (_args, ctx) => {
				await lookAround(ctx);
				return null;
			},
			lookSoon: async () => {
				arm(0);
				return null;
			},
		};
	});
	contribute(host, tidyPlugin.id("engine-kept"), (self) => void self.get(Engine, {}));
}

type StoreRef = Awaited<ReturnType<typeof storeOf>>;
const storeOf = (ctx: Ctx<PiRoamPrincipal>) => ctx.get(TidyStore, {});

/** How a list is judged, with what the store remembers. */
export const judgeOf = (
	runtime: ServerRuntime,
	machines: Judge["machines"],
	store: { readonly known: StoreRef["known"] },
): Judge => ({
	runtime,
	machines,
	known: async (sessions, context) =>
		new Map(
			(await store.known({ sessions: sessions.map(({ session }) => session) }, context)).map((row) => [
				row.session as string,
				row,
			]),
		),
});

/** The sessions a rule is about: in its places that are still there for its person, or everywhere. */
export async function inPlaces({ places }: { readonly places: RuleTerms["places"] }, ctx: Root): Promise<Seen[]> {
	if (places === null) return sessionsIn({ kind: "all" }, ctx);
	const found = new Map<string, Seen>();
	for (const place of places) {
		try {
			for (const seen of await sessionsIn({ kind: "place", place }, ctx)) found.set(seen.session, seen);
		} catch (error) {
			// Archived, gone, or no longer theirs to see.
			if (!isChordError(error, "forbidden")) throw error;
		}
	}
	return [...found.values()].sort((a, b) => a.touchedAt - b.touchedAt);
}

/** Archives or restores `session` in `place` as `person`: Pi checks their right to it in the same commit. */
const setArchived = (
	host: ServerRuntime["host"],
	person: PersonId,
	session: SessionId,
	place: WorkspaceId,
	archived: boolean,
	context: Context,
) =>
	asPerson(host, person, context, async (ctx) => {
		const at = withTicks(await ctx.get(Workspace, { workspace: place }), "move");
		if (at === undefined) throw new Error("tidy: they may not archive there");
		// Cast: a session is a workspace, by the same id.
		await at.archiveWorkspace({ workspace: session as string as WorkspaceId, archived }, ctx);
	});

/** Whether `session` is archived now; one deleted isn't. */
const isArchived = (host: ServerRuntime["host"], session: SessionId, context: Context): Promise<boolean> =>
	host.root(async (root) => {
		// Cast: a session is a workspace, by the same id.
		const workspaces = [session as string as WorkspaceId];
		const [at] = await (await root.get(Things, {})).archivedOf({ workspaces }, root);
		return at?.archived === true;
	}, context);
