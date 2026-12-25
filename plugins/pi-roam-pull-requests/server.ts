// The server: finds each session's pull requests (the linked ones, then its branch's), reads one whole for its tab, and
// keeps the links. A session's folder is asked for its branch on the session's machine; GitHub always from this one.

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
import { type Problem, type PullSummary, Pulls, PullsMade, type SessionPulls } from "./contract.ts";
import { GhError, gh } from "./gh.ts";
import { findPulls, once, readFiles, readPull } from "./github.ts";
import { type Checkout, checkoutOf, keyOf } from "./refs.ts";
import { Remembered } from "./remembered.ts";
import { LinksStore, serveLinks } from "./store.ts";

/** How long a folder's branch, and a pull request's state, are taken as read. */
const BRANCH_MS = 20_000;
const PULL_MS = 45_000;

/** A remembered read answers every caller, so none of them leaving ends it. */
const SHARED = BACKGROUND_CONTEXT;

/** A lookup's answer: a pull request, none, or why GitHub was not read. */
type Found = { readonly pull?: PullSummary | undefined; readonly problem?: Problem };

export default defineFacet((host) => {
	serveLinks(host);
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
						places.map(async ({ session, at }) => {
							const [linked, own] = await Promise.all([
								links.of({ session }, ctx),
								at === undefined ? undefined : checkoutAt(session, at, fresh),
							]);
							return { session, linked: linked.map((ref): Checkout => ({ kind: "pull", ref })), own };
						}),
					);
					const all = wanted.flatMap(({ linked, own }) => (own === undefined ? linked : [...linked, own]));
					const answers = await lookUp(found, all, fresh);
					return wanted.map(({ session, linked, own }): SessionPulls => {
						const each = [...linked, ...(own === undefined ? [] : [own])].map((checkout) => ({
							...answers.get(lookupKey(checkout)),
							linked: checkout !== own,
						}));
						const problem = each.find((one) => one.problem !== undefined)?.problem;
						return {
							session,
							pulls: once(each.flatMap(({ pull, linked }) => (pull === undefined ? [] : [{ pull, linked }]))),
							...(problem === undefined ? {} : { problem }),
						};
					});
				},
				detail: async ({ ref }, ctx) => {
					const detail = await asked(() => readPull(gh, ref, ctx.abortSignal));
					if (detail === undefined) throw invalid("args", "pulls: GitHub has no such pull request");
					return detail;
				},
				files: ({ ref, page }, ctx) => asked(() => readFiles(gh, ref, page, ctx.abortSignal)),
				link: ({ session, ref }, ctx) => links.link({ session, ref }, ctx),
				unlink: ({ session, ref }, ctx) => links.unlink({ session, ref }, ctx),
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

/** Looks `wanted` up, one request per host for all not remembered. */
async function lookUp(
	found: Remembered<Found>,
	wanted: readonly Checkout[],
	fresh: boolean,
): Promise<ReadonlyMap<string, Found>> {
	const unique = new Map(wanted.map((each) => [lookupKey(each), each]));
	const missing = Map.groupBy(
		[...unique].filter(([key]) => fresh || !found.has(key)).map(([, each]) => each),
		(each) => (each.kind === "pull" ? each.ref.host : each.repo.host),
	);
	await Promise.all(
		[...missing].map(async ([host, each]) => {
			const reading = findPulls(gh, host, each).then(
				(pulls) => pulls.map((pull): Found => ({ pull })),
				(error: unknown) => {
					if (!(error instanceof GhError)) throw error;
					return each.map((): Found => ({ problem: error.problem }));
				},
			);
			await Promise.all(each.map((one, at) => found.get(lookupKey(one), true, async () => (await reading)[at]!)));
		}),
	);
	const answers = new Map<string, Found>();
	for (const key of unique.keys()) answers.set(key, await found.get(key, false, async () => ({})));
	return answers;
}

function lookupKey(each: Checkout): string {
	return each.kind === "pull" ? keyOf(each.ref) : JSON.stringify([each.repo, each.branch]);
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
