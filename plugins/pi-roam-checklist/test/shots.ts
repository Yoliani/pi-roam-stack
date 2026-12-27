// Pictures of the plugin on a throwaway Pi with a scripted model: `npm run shots -- [folder] [more plugins' folders]`.
// Needs CHROMIUM_BIN, or a Chrome it finds.
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	DESKTOP,
	ids,
	openPage,
	PHONE,
	person,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { changes, sets } from "./pi.ts";
import { pluginCopy } from "./plugin-copy.ts";

const folder = resolve(process.argv[2] ?? "/tmp/checklist-shots");
await mkdir(folder, { recursive: true });
const own = await realpath(await mkdtemp(join(tmpdir(), "checklist-shots-")));
const more: string[] = [];
for (const other of process.argv.slice(3)) more.push(await pluginCopy(resolve(other), own));
const page = await openPage(
	{
		plugins: [TEST_MODEL_PROVIDER, await pluginCopy(resolve(import.meta.dirname, ".."), own), ...more],
		as: async (server, ctx) => {
			const root = await server.host.root(async (own) => (await own.get(Things, {})).pi({}, own), ctx);
			return person(server, { name: "Ana", in: [root], role: "admin" }, ctx);
		},
		viewport: { ...DESKTOP, width: 1280 },
		colorScheme: "light",
		allowWarnings: "pictures only",
		idleMs: 60_000,
	},
	context,
);
// Whatever hangs, this ends.
setTimeout(() => {
	console.error("shots: not done within 3 minutes");
	process.exit(1);
}, 180_000).unref();
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
try {
	const { server, browser } = page;
	const there = async (what: string) => {
		const end = Date.now() + 20_000;
		while (Date.now() < end) {
			if ((await browser.evaluate(`Boolean(${what})`)) === true) return;
			await wait(150);
		}
		await browser.screenshot(join(folder, "failed.png"));
		const words = await browser.evaluate("document.body.innerText.slice(0, 600)");
		throw new Error(`not within 20 s: ${what}\nThe page: ${words}\n${browser.errors.join("\n").slice(0, 2_000)}`);
	};
	const shot = async (name: string) => {
		await wait(900);
		await browser.screenshot(join(folder, `${name}.png`));
	};
	const by = { kind: "person", person: page.as.person } as const;
	const work = ids.folder(join(own, "webshop"));
	await mkdir(work);
	const root = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const project = await server.host.root(async (ctx) => {
		const made = { workspace: root, name: "webshop", input: { folder: work }, by };
		return (await makeWorkspace(await ctx.get(Things, {}), Project, made, ctx)).workspace;
	}, context);
	const session = async (name: string, script: string[]) => {
		const provider = await testModelProvider(server, { workspace: root, by: page.as, name, script }, context);
		const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" as const } };
		return server.host.root(async (ctx) => {
			const made = { workspace: project, name, input, by };
			return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace);
		}, context);
	};
	const say = (to: SessionId, text: string) =>
		server.host.root(async (ctx) => {
			const author = { ...by, name: "Ana" };
			await (await ctx.get(SessionControl, { session: to })).send({ text, author, requestId: text }, ctx);
		}, context);
	const visit = (to: SessionId) => page.open(`/at/w/${to}?app=${CodingApp}`);
	const line = (state: string) => there(`document.querySelector('[data-checklist-line="${state}"]') !== null`);

	const cart = await session("Keep the cart", [
		sets(
			"Find where the cart is lost",
			"Keep it in the browser",
			"Load it on the next visit",
			"Run the tests",
			"Try it on a phone",
			"Publish a preview",
			"Write the release note",
		),
		changes(
			{ id: 1, state: "done", note: "a reload clears it: src/cart.ts" },
			{ id: 2, state: "done" },
			{ id: 3, state: "done", note: "also after signing in" },
			{ id: 6, state: "blocked", note: "no access to the preview server" },
			{ id: 4, state: "doing" },
		),
		callAnswer("bash", { command: "echo '  208 passed'; sleep 60" }),
		"The tests pass.",
	]);
	await say(cart, "The cart is empty after a reload. Keep it, and tell me when I can try it.");
	await visit(cart);
	await line("working");
	await shot("line");
	await browser.click("[data-checklist-line]");
	await there(`document.querySelector("[data-checklist]") !== null`);
	await shot("list");
	await browser.colorScheme("dark");
	await shot("list-dark");
	await browser.colorScheme("light");
	await browser.click('[data-checklist-step="todo"] button + div button, [data-checklist-step="todo"] div button');
	await there(`document.querySelector('[data-checklist] input') !== null`);
	await shot("step");
	await browser.size(PHONE);
	await visit(cart);
	await line("working");
	await shot("line-phone");
	await browser.click("[data-checklist-line]");
	await there(`document.querySelector("[data-checklist]") !== null`);
	await shot("list-phone");
	await browser.size({ ...DESKTOP, width: 1280 });
	await server.host.root(
		async (ctx) => void (await (await ctx.get(SessionControl, { session: cart })).stop({}, ctx)),
		context,
	);
	await visit(cart);
	await line("paused");
	await browser.click("[data-checklist-line]");
	await there(`document.querySelector("[data-checklist]") !== null`);
	await browser.type("[data-checklist] input[placeholder]", "Tell the shop team");
	await browser.evaluate(`document.querySelector('[data-checklist] form').requestSubmit()`);
	await there(`document.querySelector("[data-checklist-changed]") !== null`);
	await shot("paused");

	// Beside a subagent, where the row is fullest.
	const crowd = await session("Prices", [
		sets("Compare the prices", "Write them down"),
		callAnswer("codemode", {
			code: `return await tools.pi__subagents__tools__spawn({ name: "price-check", task: "Look up the prices" })`,
		}),
		"I compare them now.",
		"Compared.",
	]);
	await say(crowd, "Compare our prices with last year's.");
	await visit(crowd);
	await there(`document.querySelector("[data-subagents-summary]") !== null`);
	await shot("crowded");
	await browser.size(PHONE);
	await shot("crowded-phone");
} finally {
	await page.close(context);
	await rm(own, { recursive: true, force: true });
}
process.exit(0);
