// The plugin end to end on a throwaway Pi with a stand-in `gh`: an agent opens a pull request, the sidebar shows it and
// its link opens the tab. Writes pictures: `CHROMIUM_BIN=<chromium> npm run shots -- [folder]`. It expects
// `pi-roam-machines-sidebar` and `pi-roam-look` beside this folder. Your own Pi is never touched.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmod, cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, delimiter, join, resolve } from "node:path";
import { BACKGROUND_CONTEXT as context, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	DESKTOP,
	ids,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";

const HERE = resolve(import.meta.dirname, "..");
const folder = resolve(process.argv[2] ?? "/tmp/pi-roam-pulls");
await mkdir(folder, { recursive: true });
const temporary = await mkdtemp(join(tmpdir(), "pulls-"));

const copy = async (from: string) => {
	const to = join(temporary, basename(from));
	await cp(from, to, { recursive: true, filter: (path) => !/\/(node_modules|test|\.git)$/.test(path) });
	return to;
};

/** A `gh` answering for acme/shop: #12 on the branch `faster-cart`, #9 merged on `coupons`. */
const GH = `
const args = process.argv.slice(2);
if (args[0] === "pr") { console.log("Creating pull request\\n\\nhttps://github.com/acme/shop/pull/15"); process.exit(0); }
let input = "";
process.stdin.on("data", (text) => { input += text; }).on("end", () => {
	if (args.at(-1).includes("/files")) return console.log(JSON.stringify(FILES));
	const { query } = JSON.parse(input);
	if (query.includes("reviewThreads")) return console.log(JSON.stringify({ data: { repository: { pullRequest: DETAIL(Number(/number: (\\d+)/.exec(query)[1])) } } }));
	const data = {};
	for (const part of query.split(/(?=p\\d+: repository)/).slice(1)) {
		const key = part.split(":")[0];
		const number = /pullRequest\\(number: (\\d+)/.exec(part)?.[1];
		const branch = /headRefName: "([^"]+)"/.exec(part)?.[1];
		data[key] = number ? { pullRequest: pull(Number(number)) } : { defaultBranchRef: { name: "main" }, ref: null,
			pullRequests: { nodes: branch === "faster-cart" ? [pull(12)] : branch === "coupons" ? [pull(9)] : [] } };
	}
	console.log(JSON.stringify({ data }));
});
const TITLES = { 9: "Coupon codes at checkout", 12: "Render checkout before the cart syncs", 15: "Round tax per line" };
const pull = (number) => ({ number, title: TITLES[number], url: "https://github.com/acme/shop/pull/" + number,
	state: number === 9 ? "MERGED" : "OPEN", isDraft: number === 15, mergeable: "MERGEABLE",
	reviewDecision: "CHANGES_REQUESTED", additions: 48, deletions: 12, changedFiles: 2, headRefName: "faster-cart", baseRefName: "main",
	updatedAt: "2026-01-01", headRepositoryOwner: { login: "acme" }, repository: { name: "shop", owner: { login: "acme" } },
	commits: { totalCount: 3, nodes: [{ commit: { statusCheckRollup: { state: number === 15 ? "PENDING" : "FAILURE" } } }] } });
const ago = (hours) => new Date(Date.now() - hours * 3600000).toISOString();
const DETAIL = (number) => ({ ...pull(number), createdAt: ago(30), author: { login: "ana" }, labels: { nodes: [{ name: "checkout" }] },
	body: "<!-- template -->The checkout sheet now shows the **last known totals** and refreshes them in place.\\n\\n- [x] Unit tests\\n- [ ] Empty state on phones\\n\\n<details><summary>How it was measured</summary>\\n\\nFive runs on a cold cache.\\n\\n</details>",
	checks: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: [
		{ __typename: "CheckRun", name: "test (node 26)", status: "COMPLETED", conclusion: "FAILURE", detailsUrl: "https://github.com/x", checkSuite: { workflowRun: { workflow: { name: "CI" } } } },
		{ __typename: "CheckRun", name: "e2e", status: "IN_PROGRESS", detailsUrl: "https://github.com/x", checkSuite: { workflowRun: { workflow: { name: "CI" } } } },
		{ __typename: "CheckRun", name: "lint", status: "COMPLETED", conclusion: "SUCCESS", detailsUrl: "https://github.com/x", checkSuite: { workflowRun: { workflow: { name: "CI" } } } },
		{ __typename: "StatusContext", context: "Vercel", state: "SUCCESS", targetUrl: "https://vercel.com/x" } ] } } } }] },
	reviewRequests: { nodes: [{ requestedReviewer: { login: "mia" } }] },
	latestReviews: { nodes: [{ state: "CHANGES_REQUESTED", author: { login: "bruno" } }] },
	comments: { totalCount: 1, nodes: [{ author: { login: "vercel" }, body: "Preview ready: https://shop-git-faster-cart.vercel.app", createdAt: ago(20), url: "https://github.com/c" }] },
	reviews: { totalCount: 1, nodes: [{ state: "CHANGES_REQUESTED", author: { login: "bruno" }, body: "Close. One race to look at.", submittedAt: ago(5), url: "https://github.com/r" }] },
	reviewThreads: { totalCount: 2, nodes: [
		{ isResolved: false, path: "src/cart.ts", line: 8, comments: { nodes: [
			{ author: { login: "bruno" }, body: "What if the \`id\` changes while this is out?", createdAt: ago(5), url: "https://github.com/t1" },
			{ author: { login: "ana" }, body: "Good catch, the key covers it. Adding a test.", createdAt: ago(2), url: "https://github.com/t2" } ] } },
		{ isResolved: true, path: "src/cart.ts", line: 3, comments: { nodes: [{ author: { login: "bruno" }, body: "Typo.", createdAt: ago(6), url: "https://github.com/t3" }] } } ] } });
const FILES = [
	{ filename: "src/cart.ts", status: "modified", additions: 4, deletions: 2, patch: "@@ -1,6 +1,8 @@ export function useCart\\n import { useQuery } from \\"./query.ts\\";\\n \\n-export function useCart(id: string) {\\n-\\treturn useQuery(id);\\n+/** The cart, from the cache first. */\\n+export function useCart(id: CartId) {\\n+\\tconst cached = cache.get(id);\\n+\\treturn useQuery(id, { initial: cached, stale: 5_000 });\\n }" },
	{ filename: "public/cart.png", status: "added", additions: 0, deletions: 0 } ];
`;
const bin = join(temporary, "bin");
await mkdir(bin);
await writeFile(join(bin, "gh.cjs"), GH);
await writeFile(join(bin, "gh"), `#!/bin/sh\nexec "${process.execPath}" "${bin}/gh.cjs" "$@"\n`);
await chmod(join(bin, "gh"), 0o755);
process.env.PATH = [bin, process.env.PATH].join(delimiter);

/** A repository on `branch`, whose remote is acme/shop. */
const checkout = async (branch: string) => {
	const at = join(temporary, branch);
	const git = (...args: string[]) => execFileSync("git", ["-C", at, ...args], { stdio: "ignore" });
	await mkdir(at);
	git("init", "-b", branch);
	git("remote", "add", "origin", "git@github.com:acme/shop.git");
	return ids.folder(at);
};

const page = await openPage(
	{
		plugins: [
			TEST_MODEL_PROVIDER,
			await copy(resolve(HERE, "../pi-roam-machines-sidebar")),
			await copy(HERE),
			await copy(resolve(HERE, "../pi-roam-look")),
		],
		as: owner,
		viewport: { ...DESKTOP, width: 1440 },
		colorScheme: "dark",
		allowWarnings: "pictures only",
		idleMs: 60_000,
	},
	context,
);
try {
	const { server, browser } = page;
	const by = { kind: "person", person: page.as.person } as const;
	const root = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const make = (kind: typeof Project | typeof SessionWorkspace, workspace: WorkspaceId, name: string, input: object) =>
		server.host.root(
			async (ctx) =>
				(await makeWorkspace(await ctx.get(Things, {}), kind, { workspace, name, input: input as never, by }, ctx))
					.workspace,
			context,
		);
	const model = async (name: string, script: Parameters<typeof testModelProvider>[1]["script"]) => ({
		provider: await testModelProvider(server, { workspace: root, by: page.as, name, script }, context),
		model: ids.model("faux-1"),
		thinking: "off" as const,
	});
	const notes = await make(Project, root, "Notes", { folder: server.home });
	const shop = await make(Project, root, "Shop", { folder: await checkout("faster-cart") });
	const coupons = await make(Project, root, "Shop coupons", { folder: await checkout("coupons") });
	const session = async (name: string, using: object, project = notes) => {
		const workspace = await make(SessionWorkspace, project, name, { model: using });
		await server.host.root(async (ctx) => {
			const control = await ctx.get(SessionControl, { session: sessionOf(workspace) });
			await control.send({ text: name, author: { ...by, name: "Ana" }, requestId: name }, ctx);
		}, context);
		return workspace;
	};
	const cd = (at: string, command: string) => callAnswer("bash", { command: `cd ${at} && ${command}` });
	const made = await session(
		"Tax rounding",
		await model("Makes", [cd(temporary, `${bin}/gh pr create --fill`), "Opened."]),
	);
	await session("Fix flaky cart tests", await model("Works", [cd(temporary, "sleep 600")]));
	await session(
		"Rotate deploy keys",
		await model("Asks", [
			callAnswer("codemode", {
				code: `return await tools.pi__things__workspace__ask({ question: "Rotate the eu-west-2 key now?" })`,
			}),
		]),
	);
	await session("Weekly notes", await model("Answers", ["Done."]));
	const branched = await session(
		"Faster checkout",
		await model("Answers too", ["Done.", cd(temporary, "sleep 3"), "Done again."]),
		shop,
	);
	await session("Coupon codes", await model("Answers three", ["Done."]), coupons);
	const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
	const shot = async (name: string) => {
		await wait(800);
		await browser.screenshot(join(folder, `${name}.png`));
	};
	const until = async (what: string, test: string) => {
		for (let tries = 0; tries < 60; tries++) {
			if (await browser.evaluate(test)) return;
			await wait(500);
		}
		await shot("failed");
		console.log("page errors:", browser.errors, "server errors:", server.errors, server.pageErrors);
		console.log(await browser.evaluate("document.body.innerText"));
		assert.fail(`never: ${what}`);
	};
	const send = (workspace: WorkspaceId, text: string) =>
		server.host.root(async (ctx) => {
			const control = await ctx.get(SessionControl, { session: sessionOf(workspace) });
			await control.send({ text, author: { ...by, name: "Ana" }, requestId: text }, ctx);
		}, context);
	const gone = await model("Gone", ["never"]);
	const failing = await make(SessionWorkspace, shop, "Migrate the orders table", { model: gone });
	await server.host.root(async (ctx) => {
		await (await ctx.get(Things, {})).remove({ thing: gone.provider }, ctx);
		const control = await ctx.get(SessionControl, { session: sessionOf(failing) });
		await control.send({ text: "Go", author: { ...by, name: "Ana" }, requestId: "failing" }, ctx);
	}, context);
	await page.open(`/at/w/${made}`);
	await until("the badge of the pull request the agent opened", `!!document.querySelector('[data-pull-badge="15"]')`);
	await until("a branch's own", `!!document.querySelector('[data-pull-badge="12"]')`);
	await until("a merged one", `!!document.querySelector('[data-pull-badge="9"]')`);
	await until("the working line", `!!document.querySelector('[data-session-detail="working"]')`);
	await until("the asking line", `!!document.querySelector('[data-session-detail="asks"]')`);
	await until("the failed line", `!!document.querySelector('[data-session-detail="failed"]')`);
	const twice = await browser.evaluate(`(() => {
		const shown = [...document.querySelectorAll("[data-look-session], [data-coding-row]")].filter((e) => e.checkVisibility());
		const ids = shown.map((e) => e.dataset.lookSession ?? e.dataset.codingRow);
		return ids.filter((id, at) => ids.indexOf(id) !== at).length;
	})()`);
	assert.equal(twice, 0, "every session shows once");
	await shot("sidebar");
	console.log(
		await browser.evaluate(
			`JSON.stringify([...document.querySelectorAll("[data-session-detail]")].map((e) => e.innerText))`,
		),
	);
	await until("the line under the message box", `!!document.querySelector('[data-pull-chip="15"]')`);
	await browser.click(`[data-pull-chip="15"]`);
	await until("the tab, from that line", `!!document.querySelector('[data-pull-pane] [data-pull-check="failing"]')`);
	await shot("line");
	// What a branch had stays its session's once the session's agent worked on it and another branch is out.
	await page.open(`/at/w/${branched}`);
	await until("the branch's own in the line", `!!document.querySelector('[data-pull-chip="12"]')`);
	await send(branched, "Once more");
	await until("the agent's answer", `document.body.innerText.includes("Done again.")`);
	await wait(3000);
	execFileSync("git", ["-C", join(temporary, "faster-cart"), "checkout", "-b", "other"], { stdio: "ignore" });
	await wait(21_000);
	await page.open(`/at/w/${branched}`);
	await until("the one the branch had", `!!document.querySelector('[data-pull-chip="12"]')`);
	await page.open(`/at/w/${failing}`);
	await wait(3000);
	assert.equal(
		await browser.evaluate(`document.querySelectorAll('[data-pull-chip]').length`),
		0,
		"not of a session that never worked on it",
	);
	await page.open(`/at/w/${made}`);
	await until("the session again", `!!document.querySelector('[data-pull-badge="15"]')`);
	const fold = `document.querySelector('[aria-label="Hide what is in Notes"]').click()`;
	await browser.evaluate(fold);
	await shot("folded");
	await browser.evaluate(fold.replace("Hide", "Show"));
	await wait(500);
	await browser.click(`[data-pull-badge="15"]`);
	await until("the tab", `!!document.querySelector('[data-pull-pane] [data-pull-check="failing"]')`);
	console.log(await browser.evaluate("location.href"));
	await shot("overview");
	await browser.evaluate(
		`[...document.querySelectorAll("[data-pull-pane] button")].find((e) => /^Files/.test(e.textContent)).click()`,
	);
	await until("the files", `!!document.querySelector("[data-pull-file]")`);
	await shot("files");
	await browser.colorScheme("light");
	await shot("files-light");
	console.log("page errors:", browser.errors, "server errors:", server.errors, server.pageErrors);
} finally {
	await page.close(context);
	await rm(temporary, { recursive: true, force: true });
}
