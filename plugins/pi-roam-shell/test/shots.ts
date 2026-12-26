// Pictures of the plugin on a throwaway Pi with a scripted model: `npm run shots -- [folder]`. Needs CHROMIUM_BIN, or a
// Chrome it finds.
import { mkdir, realpath, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { BACKGROUND_CONTEXT as context, sessionOf, withTicks } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	SessionControl,
	type SessionDefaultsId,
	SessionDefaultsKind,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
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
import { SessionCommands } from "../own.ts";
import { CommandStore } from "../store.ts";
import { pluginCopy, script, TOOLS } from "./pi.ts";

const folder = resolve(process.argv[2] ?? "/tmp/pi-roam-shell");
await mkdir(folder, { recursive: true });
const page = await openPage(
	{
		plugins: [TEST_MODEL_PROVIDER, await pluginCopy()],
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
	const root = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const start = script(
		`await ${TOOLS}open({ name: "staging" });
		return await ${TOOLS}start({ commands: [
			"for i in 1 2 3 4 5 6 7 8 9; do echo \\"  ✓ cart keeps item $i\\"; sleep 0.1; done; echo; echo 'Watching for changes'; sleep 600",
			"echo 'ready on http://localhost:4000'; sleep 600",
			"echo 'src/cart.ts(12,5): error TS2322: Type string is not assignable to type number.'; exit 2" ] })`,
	);
	const answers = [
		start,
		"The tests watch for changes and the shop is up. The type check runs too; I'll look at what it says once it ends.",
		"The type check failed: `src/cart.ts` line 12 gives a text where a number belongs. I'll fix that next.",
	];
	const provider = await testModelProvider(
		server,
		{ workspace: root, by: page.as, name: "Shots", script: answers },
		context,
	);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" as const };
	await server.host.root(async (ctx) => {
		const thing = (await ctx.get(OneThing, { kind: SessionDefaultsKind.name })).thing.value as SessionDefaultsId;
		const defaults = await ctx.get(SessionDefaultsKind.contract, { workspace: root, thing });
		await withTicks(defaults, "edit")!.setFields({ model }, ctx);
	}, context);
	await rm("/tmp/webshop", { recursive: true, force: true });
	await mkdir("/tmp/webshop");
	const work = ids.folder(await realpath("/tmp/webshop"));
	const { session, home } = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const project = await makeWorkspace(
			things,
			Project,
			{ workspace: root, name: "webshop", input: { folder: work }, by },
			ctx,
		);
		const made = { workspace: project.workspace, name: "Keep the cart", input: { model }, by };
		const { workspace } = await makeWorkspace(things, SessionWorkspace, made, ctx);
		return { session: sessionOf(workspace), home: project.workspace };
	}, context);
	await server.host.root(async (ctx) => {
		const said = { text: "Start the tests, the shop and a type check.", author: { ...by, name: "Ana" } };
		await (await ctx.get(SessionControl, { session })).send({ ...said, requestId: "go" }, ctx);
	}, context);
	const address = (side = "") => `/at/w/${session}${side}?app=${CodingApp}`;
	await page.open(address());
	await there(`document.querySelector("[data-shell-told]") !== null`);
	await there(`document.body.innerText.includes("I'll fix that next")`);
	await shot("line");
	await browser.click("[data-shell-bar] button");
	await there(`document.querySelectorAll("[data-shell-command]").length === 4`);
	await shot("list");
	await browser.colorScheme("dark");
	await shot("list-dark");
	await browser.click("[data-shell-command] button");
	await there(`document.querySelector("[data-shell-output]") !== null`);
	await shot("one-dark");
	await browser.colorScheme("light");
	await shot("one");
	await browser.size(PHONE);
	await page.open(address());
	await there(`document.querySelector("[data-shell-bar]") !== null`);
	await shot("line-phone");
	await browser.click("[data-shell-bar] button");
	await there(`document.querySelectorAll("[data-shell-command]").length === 4`);
	await shot("list-phone");
	await browser.click("[data-shell-command] button");
	await there(`document.querySelector("[data-shell-output]") !== null`);
	await shot("one-phone");
	await browser.size({ ...DESKTOP, width: 1280 });
	const waits = await testModelProvider(
		server,
		{
			workspace: root,
			by: page.as,
			name: "Waits",
			script: [
				callAnswer("bash", { command: "echo 'Building the shop'; sleep 45; echo 'Built in 45 s'" }),
				"The build goes on in the background. Meanwhile I'll write the release notes.",
			],
		},
		context,
	);
	const long = await server.host.root(async (ctx) => {
		const made = { workspace: home, name: "Release", input: { model: { ...model, provider: waits } }, by };
		return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace);
	}, context);
	await server.host.root(async (ctx) => {
		const said = { text: "Build the shop and write the release notes.", author: { ...by, name: "Ana" } };
		await (await ctx.get(SessionControl, { session: long })).send({ ...said, requestId: "go" }, ctx);
	}, context);
	await page.open(`/at/w/${long}?app=${CodingApp}`);
	await there(`document.querySelector("[data-shell-waiting] button") !== null`);
	await shot("move");
	await browser.size(PHONE);
	await shot("move-phone");
	await browser.size({ ...DESKTOP, width: 1280 });
	await browser.click("[data-shell-waiting] button");
	await there(
		`document.body.innerText.includes("write the release notes.\\n") || document.body.innerText.includes("Meanwhile I'll")`,
	);
	await there(`document.querySelector("[data-shell-bar]") !== null`);
	await shot("moved");
	const device = await server.host.root(
		async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value,
		context,
	);
	await page.open(`/at/w/${root}/t/${device}?app=${CodingApp}`);
	await there(`document.querySelector("[data-shell-machine]") !== null`);
	await shot("machine");
} finally {
	// Commands outlive their Pi: those of the pictures are ended here.
	const held = await page.server.host.root(async (ctx) => (await ctx.get(CommandStore, {})).held({}, ctx), context);
	for (const { session, id } of held) {
		const link = await page.server.client(page.as, context);
		await link.root(async (ctx) => (await ctx.get(SessionCommands, { session })).stop({ id }, ctx), context);
	}
	await page.close(context);
	await rm("/tmp/webshop", { recursive: true, force: true });
}
process.exit(0);
