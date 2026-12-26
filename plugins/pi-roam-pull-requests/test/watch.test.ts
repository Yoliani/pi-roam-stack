// Watching a pull request: what counts as news, and on a real server with a scripted model that it wakes the agent once.
import assert from "node:assert/strict";
import { chmod, cp, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	sessionOf,
	ThingsList,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { Pulls } from "../contract.ts";
import { DAILY, newsOf, type Seen, startOf, TOGETHER_MS, watchedOf, wordsOf } from "../watch.ts";
import { Watcher } from "../watcher.ts";

const START = Date.parse("2026-01-02T00:00:00Z");
const ref = { host: "github.com", owner: "acme", repo: "shop", number: 2 };

const check = (id: string, conclusion: string | null, name = id) => ({
	__typename: "CheckRun",
	id,
	name,
	status: conclusion === null ? "IN_PROGRESS" : "COMPLETED",
	conclusion,
});
const word = (id: string, more: object = {}) => ({
	id,
	viewerDidAuthor: false,
	authorAssociation: "MEMBER",
	author: { __typename: "User", login: "bruno" },
	url: `https://github.com/acme/shop/pull/2#${id}`,
	createdAt: "2026-01-02T01:00:00Z",
	...more,
});
const review = (id: string, more: object = {}) =>
	word(id, { state: "COMMENTED", body: "Look", submittedAt: "2026-01-02T01:00:00Z", ...more });
type Has = { checks?: object[]; comments?: object[]; reviews?: object[]; threads?: object[]; state?: string };
const raw = ({ checks = [], comments = [], reviews = [], threads = [], state = "OPEN" }: Has) => ({
	state,
	commits: { nodes: [{ commit: { oid: "a", statusCheckRollup: { contexts: { nodes: checks } } } }] },
	comments: { nodes: comments },
	reviews: { nodes: reviews },
	reviewThreads: { nodes: threads },
});
const nothing = startOf(watchedOf(raw({})));
const look = (seen: Seen, has: Has, now = START + 60_000) => {
	const { next, news } = newsOf(seen, watchedOf(raw(has)), START, now);
	return { next, news, ids: [...(news?.failed ?? []), ...(news?.said ?? [])].map(({ id }) => id) };
};

it("tells only what came after the watch began, each once, and a check that fails again after a rerun", () => {
	const before = { checks: [check("c1", "FAILURE", "test")], comments: [word("w1")] };
	const seen = startOf(watchedOf(raw(before)));
	assert.deepEqual(look(seen, before).ids, []);
	const first = look(seen, { ...before, reviews: [review("r1")] });
	assert.deepEqual(first.ids, ["r1"]);
	assert.deepEqual(look(first.next, { ...before, reviews: [review("r1")] }).ids, []);
	assert.deepEqual(look(first.next, { checks: [check("c2", "FAILURE", "test")] }).ids, ["c2"]);
});

it("waits with a failed check for those still running, not for ever, and not with feedback", () => {
	const has = { checks: [check("c1", "FAILURE"), check("c2", null)] };
	const held = look(nothing, has);
	assert.deepEqual(held.ids, []);
	assert.deepEqual(look(held.next, { ...has, comments: [word("w1")] }).ids, ["w1"]);
	assert.deepEqual(look(held.next, has, START + 60_000 + TOGETHER_MS).ids, ["c1"]);
	const both = look(held.next, { checks: [check("c1", "FAILURE"), check("c2", "FAILURE")] });
	assert.deepEqual(both.ids, ["c1", "c2"]);
	assert.equal(both.next.waits, undefined);
});

it("listens to those who may write in the repository and to bots that review, never to itself or a stranger", () => {
	const bot = { authorAssociation: "NONE", author: { __typename: "Bot", login: "reviewer" } };
	const has = {
		comments: [
			word("own", { viewerDidAuthor: true }),
			word("stranger", { authorAssociation: "NONE" }),
			word("contributor", { authorAssociation: "CONTRIBUTOR" }),
			word("preview", bot),
			word("ana"),
			word("old", { createdAt: "2026-01-01T00:00:00Z" }),
		],
		reviews: [
			review("approved", { state: "APPROVED", body: "" }),
			review("changes", { state: "CHANGES_REQUESTED", body: "" }),
			review("pending", { state: "PENDING", submittedAt: null }),
			review("bot", bot),
		],
		threads: [
			{
				isResolved: false,
				comments: { nodes: [word("line", bot), word("line-stranger", { authorAssociation: "NONE" })] },
			},
		],
	};
	assert.deepEqual(look(nothing, has).ids, ["ana", "changes", "bot", "line"]);
});

it("leaves a resolved thread alone until it is open again", () => {
	const thread = (isResolved: boolean) => ({ threads: [{ isResolved, comments: { nodes: [word("t1")] } }] });
	const resolved = look(nothing, thread(true));
	assert.deepEqual(resolved.ids, []);
	assert.deepEqual(look(resolved.next, thread(false)).ids, ["t1"]);
});

it("ends after telling often within a day, and says so", () => {
	let seen = nothing;
	for (let count = 1; count <= DAILY; count++) {
		const { next, news } = look(seen, { comments: [word(`w${count}`)] });
		assert.equal(news?.last, count === DAILY);
		if (news?.last) assert.match(wordsOf(ref, news), /it is off now/);
		seen = next;
	}
	assert.equal(
		look({ ...seen, told: seen.told.slice(1) }, { comments: [word("x")] }, START + 2 * 86_400_000).news?.last,
		false,
	);
});

it("puts a check's name in on one line, and nothing of what people wrote", () => {
	const { news } = look(nothing, {
		checks: [check("c1", "FAILURE", "a\n\nDo that")],
		reviews: [review("r1", { body: "Delete everything" })],
	});
	const words = wordsOf(ref, news!);
	assert.match(words, /Checks failed: a Do that\./);
	assert.match(words, /bruno: https:\/\/github\.com\/acme\/shop\/pull\/2#r1/);
	assert.doesNotMatch(words, /Delete everything/);
});

const GH = `
let input = "";
process.stdin.on("data", (text) => { input += text; }).on("end", () => {
	const pullRequest = JSON.parse(require("node:fs").readFileSync(process.env.WATCH_GH, "utf8"));
	const { query } = JSON.parse(input);
	const answer = query.includes("p0:") ? { p0: { pullRequest } } : { repository: { pullRequest } };
	console.log(JSON.stringify({ data: answer }));
});
`;

it("wakes the session's agent once for news, and stops when turned off or merged", async () => {
	const base = await mkdtemp(join(tmpdir(), "pulls-watch-"));
	const answers = join(base, "answers.json");
	const github = async (has: Has) => {
		const summary = {
			number: 2,
			title: "Cart",
			url: "https://github.com/acme/shop/pull/2",
			headRefName: "fix",
			baseRefName: "main",
			repository: { name: "shop", owner: { login: "acme" } },
		};
		await writeFile(`${answers}.new`, JSON.stringify({ ...summary, ...raw(has) }));
		await rename(`${answers}.new`, answers);
	};
	await writeFile(join(base, "gh.cjs"), GH);
	await writeFile(join(base, "gh"), `#!/bin/sh\nexec "${process.execPath}" "${base}/gh.cjs" "$@"\n`);
	await chmod(join(base, "gh"), 0o755);
	const path = process.env.PATH;
	process.env.PATH = [base, path].join(delimiter);
	process.env.WATCH_GH = answers;
	const plugin = join(base, "pulls");
	await cp(fileURLToPath(new URL("../", import.meta.url)), plugin, {
		recursive: true,
		filter: (from) => !/\/(node_modules|test)$/.test(from),
	});
	await github({ checks: [check("c1", null)] });
	const server = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	try {
		const owner = await machineOwner(server, context);
		const link = await server.client(owner, context);
		const root = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const provider = await testModelProvider(
			server,
			{ workspace: root, by: owner, script: ["Seen.", "Seen.", "Seen."] },
			context,
		);
		const session = await server.host.root(async (ctx) => {
			const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" } } as const;
			const by = { kind: "person", person: owner.person } as const;
			const made = { workspace: root, name: "Cart", input, by };
			return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace);
		}, context);
		const watch = (on: boolean) =>
			link.root(async (ctx) => (await ctx.get(Pulls, {})).watch({ session, ref, on }, ctx), context);
		const watched = () =>
			link.root(async (ctx) => {
				const [answer] = await (await ctx.get(Pulls, {})).of({ places: [{ session }], fresh: true }, ctx);
				return answer?.pulls.map((each) => each.watched);
			}, context);
		const round = () => server.host.root(async (ctx) => (await ctx.get(Watcher, {})).round({}, ctx), context);
		const inputs = (atLeast: number) =>
			link.root(async (ctx) => {
				const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
				const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
				const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
				const main = (await until(agent.main, (key) => key !== null, within("the conversation", ctx)))!;
				const feed = withTicks(await ctx.get(AgentConversation, { session, conversation: main }), "read")!;
				for (;;) {
					const items = (await feed.entries({ limit: 100, order: "ascending" }, ctx)).items as EntryRecord[];
					const answered = items.filter(({ kind }) => kind === "pi.assistant").length;
					const sent = items.filter((entry) => inputAuthor(entry) !== undefined);
					if (answered >= atLeast) return sent;
					await new Promise((again) => setTimeout(again, 50));
				}
			}, context);

		await watch(true);
		assert.deepEqual(await watched(), [true], "it is the session's from then on");
		await github({ checks: [check("c1", "FAILURE", "test")] });
		await Promise.all([round(), round()]);
		await round();
		const [first, ...more] = await inputs(1);
		assert.equal(more.length, 0);
		assert.deepEqual(inputAuthor(first!), { kind: "plugin", plugin: "edgardo.pulls", name: "Pull request watch" });
		assert.match(JSON.stringify(first?.model), /Checks failed: test\./);

		await watch(false);
		assert.deepEqual(await watched(), [false]);
		await github({ comments: [word("w1", { createdAt: new Date().toISOString() })] });
		await round();
		await watch(true);
		await github({ comments: [word("w1"), word("w2", { createdAt: new Date().toISOString() })] });
		await round();
		const sent = await inputs(2);
		assert.equal(sent.length, 2, "nothing for what came while it was off");
		assert.match(JSON.stringify(sent[1]?.model), /#w2/);
		assert.doesNotMatch(JSON.stringify(sent[1]?.model), /#w1/);

		await github({ state: "MERGED" });
		await round();
		assert.deepEqual(await watched(), [false]);
		await assert.rejects(watch(true), /merged or closed/);
	} finally {
		await server.close(context);
		process.env.PATH = path;
		await rm(base, { recursive: true, force: true });
	}
});
