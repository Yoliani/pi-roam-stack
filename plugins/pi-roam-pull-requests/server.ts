// The server: finds each session's pull requests (its branch's, the linked ones, those its branches had), reads one whole for its tab, and
// keeps the links; `watcher.ts` looks at the watched ones. A session's folder is asked for its branch on the session's machine; GitHub always from this one.

import {
	allow,
	BACKGROUND_CONTEXT,
	type Context,
	constant,
	defineFacet,
	deny,
	invalid,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import type { LocationInput } from "@earendil-works/pi-roam/v1/harness";
import { admitOwner, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, type MachineHost, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { GitHubNow } from "./contract.server.ts";
import { Pulls, PullsMade, type SessionPulls } from "./contract.ts";
import { readWants } from "./events.ts";
import { GhError, gh } from "./gh.ts";
import { type Found, readFiles, readPull } from "./github.ts";
import { linkable, lookUp, pullsOf } from "./look-up.ts";
import { type Checkout, checkoutOf, keyOf } from "./refs.ts";
import { Remembered } from "./remembered.ts";
import { isOver } from "./status.ts";
import { LinksStore, serveLinks } from "./store.ts";
import { readWatched, startOf } from "./watch.ts";
import { serveWatcher } from "./watcher.ts";

/** How long a folder's branch, and a pull request's state, are taken as read. */
const BRANCH_MS = 20_000;
const PULL_MS = 45_000;

/** A remembered read answers every caller, so none of them leaving ends it. */
const SHARED = BACKGROUND_CONTEXT;

export default defineFacet((host, self) => {
	serveLinks(host);
	serveWatcher(host);
	host.serve(GitHubNow, () => ({
		look: async (want, ctx) => (await readWants(gh, [want], new Set(), Date.now(), ctx.abortSignal))[0]!,
	}));
	self.contribute(SessionRemoved, async (session, ctx) => {
		await (await ctx.get(LinksStore, {})).forget({ session }, ctx);
	});
	const checkouts = new Remembered<Checkout | undefined>(BRANCH_MS);
	const found = new Remembered<Found>(PULL_MS);

	host.serve(
		Pulls,
		(_params, _principal, _admitted, self) => {
			const things = self.get(Things, {});
			const machines = self.registry(MachineConnections);
			const links = self.get(LinksStore, {});
			const checkoutAt = (session: SessionId, at: LocationInput, fresh: boolean) =>
				checkouts.get(`${at.machine}\n${at.folder}`, fresh, async () => {
					try {
						const on = await reachMachine(things, machines.value, session, at.machine, SHARED);
						return on === undefined ? undefined : await readCheckout(on, at.folder, SHARED);
					} catch {
						// A machine that is off: its sessions have no branch to go by now.
						return undefined;
					}
				});
			return {
				of: async ({ places, fresh }, ctx) => {
					const wanted = await Promise.all(
						places.map(async ({ session, at, worked = false }) => {
							const [kept, watched, own] = await Promise.all([
								links.of({ session }, ctx),
								links.watched({ session }, ctx),
								at === undefined ? undefined : checkoutAt(session, at, fresh),
							]);
							return { session, ...kept, watched, own, working: worked };
						}),
					);
					const all = wanted.flatMap(({ linked, worked, own }): Checkout[] => [
						...[...linked, ...worked].map((ref) => ({ kind: "pull" as const, ref })),
						...(own === undefined ? [] : [own]),
					]);
					const answers = await lookUp(gh, found, all, fresh);
					return Promise.all(
						wanted.map(async ({ session, working, watched, ...has }): Promise<SessionPulls> => {
							const { pulls, branch, problem } = pullsOf(has, answers);
							if (working && branch !== undefined && !isOver(branch.state)) {
								const key = keyOf(branch.ref);
								if (![...has.linked, ...has.worked].some((ref) => keyOf(ref) === key))
									await links.keep({ session, ref: branch.ref }, ctx);
							}
							return {
								session,
								pulls: pulls.map((each) => ({ ...each, watched: watched.includes(keyOf(each.pull.ref)) })),
								...(problem === undefined ? {} : { problem }),
							};
						}),
					);
				},
				detail: async ({ ref }, ctx) => {
					const detail = await asked(() => readPull(gh, ref, ctx.abortSignal));
					if (detail === undefined) throw invalid("args", "pulls: GitHub has no such pull request");
					return detail;
				},
				files: ({ ref, page }, ctx) => asked(() => readFiles(gh, ref, page, ctx.abortSignal)),
				link: async ({ session, ref }, ctx) => {
					const at = await linkable(gh, found, ref);
					if ("problem" in at) throw invalid("args", `pulls: ${at.problem.detail}`);
					return links.link({ session, ref: at.ref }, ctx);
				},
				unlink: ({ session, ref }, ctx) => links.unlink({ session, ref }, ctx),
				watch: async ({ session, ref, on }, ctx) => {
					if (!on) return links.unwatch({ session, ref }, ctx);
					// What is there now is known: the watch is of what comes.
					const now = await asked(() => readWatched(gh, ref, ctx.abortSignal));
					if (now.over) throw invalid("args", "pulls: this pull request is merged or closed");
					return links.watch({ session, ref, seen: startOf(now) }, ctx);
				},
			};
		},
		{ admit: admitOwner },
	);

	host.serve(
		PullsMade,
		({ session }, _principal, _admitted, self) => {
			const links = self.get(LinksStore, {});
			return { made: ({ ref }, ctx) => links.link({ session, ref }, ctx) };
		},
		{
			admit: ({ session }, principal) =>
				constant(
					principal.kind === "worker" && principal.session === session
						? allow({})
						: deny("pulls: only a session's own agents link what they made"),
				),
		},
	);
});

/** Runs a read of one pull request, its failure in `gh`'s words. */
async function asked<T>(read: () => Promise<T>): Promise<T> {
	try {
		return await read();
	} catch (error) {
		if (error instanceof GhError) throw invalid("args", `pulls: ${error.problem.detail}`);
		throw error;
	}
}

/** The branch checked out at `folder` and what its repository says of it; `undefined` outside one. */
async function readCheckout(on: MachineHost, folder: string, ctx: Context): Promise<Checkout | undefined> {
	const git = async (...args: string[]) => {
		let out = "";
		const result = await on.env.exec(
			["git", "--no-optional-locks", "-C", folder, ...args],
			{
				timeout: 10_000,
				env: { GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" },
				onOutput: (text, _context, info) => {
					if (info.stream !== "stderr" && out.length < 1_000_000) out += text;
				},
			},
			ctx,
		);
		return result.ok && result.value.exitCode === 0 ? out : undefined;
	};
	const [branch, config] = await Promise.all([
		git("symbolic-ref", "--short", "-q", "HEAD"),
		git("config", "--get-regexp", "^(remote\\..*\\.url|branch\\..*\\.(remote|merge))$"),
	]);
	return branch === undefined || config === undefined ? undefined : checkoutOf(branch.trim(), config);
}
