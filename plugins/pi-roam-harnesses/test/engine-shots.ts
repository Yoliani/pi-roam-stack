// SPIKE. Pictures of sessions and subagents on a harness, on a throwaway Pi with the stand-in harness:
// `CHROMIUM_BIN=<chromium> node --import @earendil-works/pi-roam/v1/testing/register test/engine-shots.ts <folder>`.
import { cp, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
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
import { HarnessEngines } from "../engine/contract.ts";
import { commandVariable, HARNESS_IDS } from "../harnesses.ts";

const pictures = resolve(process.argv[2] ?? "");
await mkdir(pictures, { recursive: true });
const own = await realpath(await mkdtemp(join(tmpdir(), "harness-shots-")));
const plugin = join(own, "pi-roam-harnesses");
const skip = new Set(["node_modules", "test"]);
await cp(resolve(import.meta.dirname, ".."), plugin, { recursive: true, filter: (from) => !skip.has(basename(from)) });
const work = join(own, "web-shop");
await mkdir(work);
for (const id of HARNESS_IDS)
	process.env[commandVariable(id)] = fileURLToPath(new URL("fake-harness.mjs", import.meta.url));
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const page = await openPage(
	{
		plugins: [TEST_MODEL_PROVIDER, plugin],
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
	const author = { kind: "person", person: page.as.person, name: "Ada" } as const;
	const { home, engines } = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const made = { workspace: await things.pi({}, ctx), name: "Web shop", input: { folder: ids.folder(work) }, by };
		const { workspace } = await makeWorkspace(things, Project, made, ctx);
		return {
			home: workspace,
			engines: (await ctx.get(OneThing, { kind: HarnessEngines.name })).thing.value as ProviderId,
		};
	}, context);
	const start = async (name: string, provider: ProviderId, model: string, text: string) =>
		server.host.root(async (ctx) => {
			const input = { model: { provider, model: ids.model(model), thinking: "off" as const } };
			const made = await makeWorkspace(
				await ctx.get(Things, {}),
				SessionWorkspace,
				{ workspace: home, name, input, by },
				ctx,
			);
			const session = sessionOf(made.workspace);
			await (await ctx.get(SessionControl, { session })).send({ text, author, requestId: name }, ctx);
			return made.workspace;
		}, context);
	const step = (title: string, output: string) => ({ tool: { title, input: { command: title }, output } });
	const never = join(own, "never");
	const tasks = [
		{
			name: "claude-review",
			harness: "claude-code",
			steps: [step("git diff main", "3 files changed"), { ask: "npm audit fix" }],
		},
		{ name: "codex-tests", harness: "codex", steps: [step("npm test", "42 passed"), { say: "All 42 tests pass." }] },
		{
			name: "opencode-docs",
			harness: "opencode",
			steps: [step("rg checkout docs", "docs/checkout.md"), { hold: never }],
		},
	];
	const code = `return await Promise.all(${JSON.stringify(tasks)}.map(({ name, harness, steps }) =>
		tools.pi__subagents__tools__spawn({ name, task: "script:" + JSON.stringify(steps),
			model: { provider: ${JSON.stringify(engines)}, model: harness, thinking: "off" } })))`;
	const lead = await testModelProvider(
		server,
		{
			workspace: home,
			by: page.as,
			script: [
				callAnswer("codemode", { code }),
				"Three harnesses are on it. I go on with the form meanwhile.",
				"Codex is done: all 42 tests pass.",
			],
		},
		context,
	);
	const main = await start("Ship the checkout", lead, "faux-1", "Review the branch, run the tests and fix the docs.");
	const direct = await start(
		"Tidy the cart",
		engines,
		"claude-code",
		`script:${JSON.stringify([{ say: "I look at the cart first." }, step("rg addToCart src", "src/cart.ts:12"), step("npm test -- cart", "8 passed"), { say: "The cart had one unused helper. I removed it, and its 8 tests pass." }])}`,
	);
	await wait(6_000);
	const shot = async (workspace: string, name: string) => {
		await page.open(`/at/w/${workspace}?app=${CodingApp}`);
		await wait(4_000);
		await browser.screenshot(join(pictures, `${name}.png`));
	};
	await shot(direct, "session-on-claude-code");
	await shot(main, "three-harness-subagents");
	console.log(browser.errors.slice(0, 5), server.errors.map(String).slice(0, 5));
} finally {
	await page.close(context);
	await rm(own, { recursive: true, force: true });
}
