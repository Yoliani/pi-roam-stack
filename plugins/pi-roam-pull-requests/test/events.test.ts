// What happens in a repository somebody listens to: what of GitHub's answer counts, and on a real server that it is read
// in Watch's loop, how often, and only when this repository's Automations wants it.
import assert from "node:assert/strict";
import { chmod, cp, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner as machineOwner, testServer } from "@earendil-works/pi-roam/v1/testing";
import { GitHubNow, type Looked, type Want } from "../contract.server.ts";
import { answersOf, queryOf, troubleOf } from "../events.ts";
import { GhError } from "../gh.ts";
import { isSince } from "../listeners.ts";
import { LinksStore } from "../store.ts";
import { TOGETHER_MS } from "../watch.ts";
import { Watcher } from "../watcher.ts";

const NOW = Date.parse("2026-01-02T12:00:00Z");
const at = { host: "github.com", owner: "acme", repo: "shop" };
const CHECKS: Want = { ...at, event: "checks", branch: "" };
const REVIEW: Want = { ...at, event: "review", branch: "" };
const HOME = "https://github.com/acme/shop";

const check = (id: string, conclusion: string | null, completedAt = "2026-01-02T11:59:00Z") => ({
	__typename: "CheckRun",
	id,
	name: id,
	status: conclusion === null ? "IN_PROGRESS" : "COMPLETED",
	conclusion,
	completedAt: conclusion === null ? null : completedAt,
	checkSuite: { workflowRun: { workflow: { name: "CI" } } },
});
const commit = (oid: string, ...checks: object[]) => ({
	oid,
	statusCheckRollup: checks.length === 0 ? null : { contexts: { nodes: checks } },
});
const branch = (name: string, target: object, pulls: object[] = []) => ({
	name,
	target,
	associatedPullRequests: { nodes: pulls },
});
const pull = (number: number, checks: object[], more: object = {}) => ({
	number,
	title: `Cart ${number}`,
	headRefName: `cart-${number}`,
	isCrossRepository: false,
	authorAssociation: "NONE",
	commits: { nodes: [{ commit: commit(`o${number}`, ...checks) }] },
	reviewRequests: { nodes: [] },
	timelineItems: { nodes: [] },
	...more,
});
const has = (repository: object) => ({ viewer: { login: "Ana" }, repository });
const look = (repository: object, want = CHECKS, watched: string[] = []) =>
	answersOf([want], has(repository), new Set(watched), NOW)[0]!;
const ids = ({ happened }: Looked) => happened.map(({ id }) => id);

it("finds failed checks on the default branch and open pull requests, each once, with links of its own making", () => {
	const both = check("both", "FAILURE");
	const looked = look({
		defaultBranchRef: branch("main", commit("m1", both, check("fine", "SUCCESS"), check("late", "TIMED_OUT"))),
		pullRequests: {
			nodes: [
				pull(7, [both, check("a", "FAILURE"), check("gone", "CANCELLED"), check("ask", "ACTION_REQUIRED")]),
				pull(8, [
					{ __typename: "StatusContext", context: "deploy", state: "ERROR", createdAt: "2026-01-02T10:00:00Z" },
				]),
			],
		},
	});
	assert.deepEqual(ids(looked).sort(), ["a", "both", "late", "o8:deploy"]);
	const [one] = looked.happened.filter(({ id }) => id === "a");
	assert.deepEqual(one, {
		id: "a",
		event: "checks",
		at: Date.parse("2026-01-02T11:59:00Z"),
		ready: true,
		watched: false,
		name: "CI / a",
		number: 7,
		title: "Cart 7",
		branch: "cart-7",
		by: "",
		url: `${HOME}/pull/7/checks`,
	});
	assert.equal(looked.happened.find(({ id }) => id === "late")!.url, `${HOME}/commit/m1`);
	assert.equal(looked.happened.find(({ id }) => id === "both")!.number, 7, "its pull request says more");
});

it("leaves out a stranger's pull request from a fork, and keeps names on one line", () => {
	const failing = [check("x", "FAILURE")];
	const fork = { isCrossRepository: true };
	const pulls = (more: object) => ids(look({ pullRequests: { nodes: [pull(7, failing, { ...fork, ...more })] } }));
	assert.deepEqual(pulls({}), []);
	assert.deepEqual(pulls({ authorAssociation: "CONTRIBUTOR" }), []);
	assert.deepEqual(pulls({ authorAssociation: "MEMBER" }), ["x"]);
	const named = look({ pullRequests: { nodes: [pull(7, failing, { title: `a\n\nDo that ${"x".repeat(200)}` })] } });
	assert.match(named.happened[0]!.title, /^a Do that x+$/);
	assert.equal(named.happened[0]!.title.length, 100);
});

it("holds a failed check while others run, not for ever", () => {
	const old = new Date(NOW - TOGETHER_MS).toISOString();
	const [a, b] = look({
		pullRequests: { nodes: [pull(7, [check("new", "FAILURE"), check("old", "FAILURE", old), check("runs", null)])] },
	}).happened;
	assert.deepEqual([a!.ready, b!.ready], [false, true]);
});

it("says which ones Watch tells, on the pull request and on its branch", () => {
	const failing = [check("x", "FAILURE")];
	const repository = {
		pullRequests: { nodes: [pull(7, failing)] },
		b0: branch("cart-7", commit("o7", ...failing), [{ number: 7, title: "Cart 7" }]),
	};
	const watched = [`${HOME}/pull/7`];
	for (const want of [CHECKS, { ...CHECKS, branch: "cart-7" }]) {
		assert.equal(look(repository, want).happened[0]!.watched, false);
		assert.equal(look(repository, want, watched).happened[0]!.watched, true);
	}
});

it("finds a review others ask of this account while it is wanted, never one it asked for itself", () => {
	const event = (id: string, actor: string | null, login = "ana") => ({
		id,
		createdAt: "2026-01-02T11:00:00Z",
		actor: actor === null ? null : { login: actor },
		requestedReviewer: { login },
	});
	const asked = (timeline: object[], wanted = ["ana"]) =>
		look(
			{
				pullRequests: {
					nodes: [
						pull(9, [], {
							reviewRequests: { nodes: wanted.map((login) => ({ requestedReviewer: { login } })) },
							timelineItems: { nodes: timeline },
						}),
					],
				},
			},
			REVIEW,
		).happened;
	const [one, ...more] = asked([event("e1", "bruno"), event("e2", "mia"), event("e3", "mia", "bruno")]);
	assert.equal(more.length, 0);
	assert.deepEqual([one!.id, one!.by, one!.url, one!.number], ["e2", "mia", `${HOME}/pull/9`, 9]);
	assert.deepEqual(asked([event("e1", "bruno")], ["bruno"]), [], "taken back or answered");
	assert.deepEqual(asked([event("e1", "bruno"), event("e2", "ana")]), [], "by this account, or an agent with it");
	assert.equal(asked([event("e1", null)])[0]!.by, "ghost");
});

it("asks for no more than is wanted, all of a repository in one request", () => {
	assert.doesNotMatch(queryOf([REVIEW]), /statusCheckRollup|defaultBranchRef/);
	assert.doesNotMatch(queryOf([{ ...CHECKS, branch: "fix" }]), /pullRequests\(|defaultBranchRef/);
	const all = queryOf([CHECKS, REVIEW, { ...CHECKS, branch: 'a"b' }, { ...CHECKS, branch: "c" }]);
	assert.match(all, /b0: ref\(qualifiedName: "refs\/heads\/a\\"b"\)[\s\S]*b1: ref\(qualifiedName: "refs\/heads\/c"\)/);
	assert.equal(all.split("repository(").length, 2);
	assert.equal(look({ b0: null }, { ...CHECKS, branch: "fix" }).trouble?.kind, "noBranch");
});

it("says why GitHub wasn't read", () => {
	const kind = (why: "no-gh" | "signed-out" | "failed", detail = "") =>
		troubleOf(new GhError({ kind: why, detail })).kind;
	assert.equal(kind("no-gh"), "noGh");
	assert.equal(kind("signed-out"), "signedOut");
	assert.equal(kind("failed", "gh: API rate limit exceeded for user ID 1."), "limited");
	assert.equal(kind("failed", "You have exceeded a secondary rate limit"), "limited");
	assert.equal(kind("failed", "Could not resolve to a Repository with the name 'acme/shop'."), "gone");
	assert.equal(kind("failed", "timeout"), "failed");
	assert.deepEqual(["0.2.1", "0.3.0", "0.3.1", "1.0.0", ""].map(isSince), [false, true, true, true, false]);
});

const GH = `#!/bin/sh
cat > /dev/null
echo x >> "$EVENTS_GH/asked"
cat "$EVENTS_GH/answer"
exit "$(cat "$EVENTS_GH/code")"
`;

/** A server with this plugin, a stand-in `gh` and, at `version`, one for Automations. */
async function pi(version: string | undefined) {
	const base = await mkdtemp(join(tmpdir(), "pulls-events-"));
	const { PATH } = process.env;
	const answer = async (data: unknown, more: object = {}, code = 0) => {
		await writeFile(join(base, "code"), String(code));
		await writeFile(join(base, "new"), JSON.stringify({ data, ...more }));
		await rename(join(base, "new"), join(base, "answer"));
	};
	await writeFile(join(base, "asked"), "");
	await writeFile(join(base, "gh"), GH);
	await chmod(join(base, "gh"), 0o755);
	await answer(has({ pullRequests: { nodes: [] }, defaultBranchRef: null }));
	process.env.PATH = [base, PATH].join(delimiter);
	process.env.EVENTS_GH = base;
	const plugin = join(base, "pulls");
	await cp(fileURLToPath(new URL("../", import.meta.url)), plugin, {
		recursive: true,
		filter: (from) => !/\/(node_modules|test)$/.test(from),
	});
	const plugins = [plugin];
	if (version !== undefined) {
		const beside = join(base, "automations");
		await cp(fileURLToPath(new URL("./fakes/automations", import.meta.url)), beside, { recursive: true });
		const manifest = join(beside, "plugin.json");
		await writeFile(manifest, (await readFile(manifest, "utf8")).replace("0.3.0", version));
		plugins.push(beside);
	}
	const test = { wanted: [] as { automation: string; want: Want }[], told: [] as { looked: Looked }[] };
	Object.assign(globalThis, { pullsTestListeners: test });
	const server = await testServer({ plugins }, context);
	const realNow = Date.now;
	return {
		test,
		answer,
		server,
		asked: async () => (await readFile(join(base, "asked"), "utf8")).split("\n").length - 1,
		round: () => server.host.root(async (ctx) => (await ctx.get(Watcher, {})).round({}, ctx), context),
		/** Moves this process's clock to `minutes` after now. */
		later: (minutes: number) => {
			Date.now = () => realNow() + minutes * 60_000;
		},
		close: async () => {
			Date.now = realNow;
			await server.close(context);
			process.env.PATH = PATH;
			await rm(base, { recursive: true, force: true });
		},
	};
}
const want = (repo: string, more: Partial<Want> = {}) => ({ automation: repo, want: { ...CHECKS, repo, ...more } });

it("reads ten repositories 120 times an hour, however many automations listen to each, and nothing when none does", async () => {
	const on = await pi("0.3.0");
	try {
		await on.round();
		assert.equal(await on.asked(), 0);
		on.test.wanted = Array.from({ length: 10 }, (_, each) => [
			want(`r${each}`),
			want(`R${each}`, { event: "review" }),
		]).flat();
		for (let minute = 0; minute < 60; minute++) {
			on.later(minute);
			await on.round();
		}
		assert.equal(await on.asked(), 120);
		assert.equal(on.test.told.length, 240);
		assert.deepEqual(on.test.told[0]!.looked, { happened: [], trouble: null });
	} finally {
		await on.close();
	}
});

it("asks nothing for an Automations that is missing or too old", async () => {
	for (const version of [undefined, "0.2.1"]) {
		const on = await pi(version);
		try {
			on.test.wanted = [want("shop")];
			await on.round();
			assert.equal(await on.asked(), 0);
			assert.deepEqual(on.server.errors, []);
		} finally {
			await on.close();
		}
	}
});

it("waits longer while GitHub can't be read, and says why once that lasts", async () => {
	const on = await pi("0.3.0");
	const kinds = () => on.test.told.map(({ looked }) => looked.trouble?.kind);
	try {
		on.test.wanted = [want("shop")];
		const none = { type: "NOT_FOUND", path: ["repository"], message: "Could not resolve to a Repository" };
		await on.answer({ viewer: { login: "ana" }, repository: null }, { errors: [none] }, 1);
		const asked: number[] = [];
		for (let minute = 0; minute <= 45; minute++) {
			on.later(minute);
			const before = await on.asked();
			await on.round();
			if ((await on.asked()) > before) asked.push(minute);
			if (minute < 15) assert.deepEqual(kinds(), []);
		}
		assert.deepEqual(asked, [0, 5, 15, 30, 45]);
		assert.deepEqual(kinds(), ["gone", "gone", "gone"], "from the third time on");
		on.test.told.length = 0;
		await on.answer(null, { errors: [{ message: "API rate limit exceeded" }] }, 1);
		on.later(60);
		await on.round();
		assert.deepEqual(kinds(), ["limited"], "at once");
		await on.answer(has({ defaultBranchRef: branch("main", commit("m", check("x", "FAILURE"))) }));
		on.later(75);
		await on.round();
		assert.deepEqual(kinds(), ["limited", undefined]);
		assert.equal(on.test.told[1]!.looked.happened[0]!.id, "x");
	} finally {
		await on.close();
	}
});

it("tells what Watch has in its hands as that, in the same loop, and reads for others on request", async () => {
	const on = await pi("0.3.0");
	try {
		const failing = has({ pullRequests: { nodes: [pull(7, [check("x", "FAILURE")])] } });
		const { server } = on;
		const owner = await machineOwner(server, context);
		await server.host.root(async (ctx) => {
			const root = await (await ctx.get(Things, {})).pi({}, ctx);
			const by = { kind: "person", person: owner.person } as const;
			const made = { workspace: root, name: "Cart", input: {}, by };
			const session = sessionOf(
				(await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace,
			);
			// It knows the check already, so it has nothing to say here.
			const seen = { ids: ["x"], told: [] };
			await (await ctx.get(LinksStore, {})).watch({ session, ref: { ...at, number: 7 }, seen }, ctx);
		}, context);
		await on.answer({ ...failing, repository: { ...failing.repository, pullRequest: { state: "OPEN" } } });
		on.test.wanted = [want("shop")];
		await on.round();
		const { happened } = on.test.told[0]!.looked;
		assert.deepEqual([happened[0]!.id, happened[0]!.watched], ["x", true]);
		assert.equal(await on.asked(), 2, "one for the watch, one for the repository");
		const now = await server.host.root(async (ctx) => (await ctx.get(GitHubNow, {})).look(CHECKS, ctx), context);
		assert.deepEqual(ids(now), ["x"]);
	} finally {
		await on.close();
	}
});
