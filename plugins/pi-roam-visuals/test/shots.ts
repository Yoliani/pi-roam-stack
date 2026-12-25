// Pictures of every drawing in a real chat, on a throwaway Pi with a scripted model:
// `CHROMIUM_BIN=<chromium> npm run shots -- [folder] [--beside=<plugin folder>]`. `--beside` loads one more plugin (a
// look). Your own Pi is never touched. It also checks what a page test can't: that all fits, and that a drawing moves
// once, not after a reload nor for who asked for less motion.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	DESKTOP,
	ids,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { SHOW_TOOL } from "../plugin.ts";
import { pluginCopy } from "./plugin-copy.ts";
import * as samples from "./samples.ts";

const args = process.argv.slice(2);
const folder = resolve(args.find((arg) => !arg.startsWith("--")) ?? "/tmp/pi-roam-visuals");
const beside = args.find((arg) => arg.startsWith("--beside="))?.slice("--beside=".length);
await mkdir(folder, { recursive: true });
const temporary = await mkdtemp(join(tmpdir(), "visuals-"));
const plugins = [TEST_MODEL_PROVIDER, await pluginCopy(resolve(import.meta.dirname, ".."), temporary)];
if (beside !== undefined) plugins.push(await pluginCopy(resolve(beside), temporary));

const DONE = "That is the conclusion.";
const names = Object.keys(samples);
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

for (const [size, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	const page = await openPage(
		{ plugins, as: owner, viewport, colorScheme: "dark", allowWarnings: "pictures only", idleMs: 60_000 },
		context,
	);
	const { browser, server } = page;
	try {
		const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const script = [...Object.values(samples).map((sample) => callAnswer(SHOW_TOOL, sample as never)), DONE];
		const provider = await testModelProvider(server, { workspace: pi, by: page.as, script }, context);
		const session = await server.host.root(async (ctx) => {
			const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" as const } };
			const by = { kind: "person", person: page.as.person } as const;
			const made = { workspace: pi, name: "Visuals", input, by };
			return (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace;
		}, context);
		await page.open(`/at/w/${session}`);
		await browser.wait(`document.querySelector("[data-composer-field] [contenteditable]") !== null`);
		await browser.evaluate(`(() => {
			window.moved = 0;
			document.addEventListener("animationstart", (event) => {
				if (event.target.closest("[data-visual]")) window.moved++;
			}, true);
		})()`);
		const features = (value: string) => [
			{ name: "prefers-reduced-motion", value },
			{ name: "prefers-color-scheme", value: "dark" },
		];
		if (size === "phone") await browser.call("Emulation.setEmulatedMedia", { features: features("reduce") });
		await browser.type("[data-composer-field] [contenteditable]", "Show me");
		await browser.click("[data-composer-send]");
		const drawn = async () => {
			await browser.wait(`document.querySelectorAll("[data-visual]").length === ${names.length}`);
			await browser.wait(`document.body.innerText.includes(${JSON.stringify(DONE)})`);
			await wait(1500);
		};
		await drawn();
		const moved = await browser.evaluate<number>("window.moved");
		assert.ok(size === "phone" ? moved === 0 : moved > 0, `${size}: ${moved} parts moved`);
		await browser.reload();
		await drawn();
		assert.equal(await browser.evaluate(`document.querySelectorAll("[data-visual-moves]").length`), 0);
		for (const scheme of ["dark", "light"] as const) {
			await browser.colorScheme(scheme);
			for (const [at, name] of names.entries()) {
				const figure = `document.querySelectorAll("[data-visual]")[${at}]`;
				await browser.evaluate(`${figure}.scrollIntoView({ block: "center" })`);
				await wait(400);
				const out = await browser.evaluate<string[]>(`(() => {
					const box = ${figure}.getBoundingClientRect();
					return [...${figure}.querySelectorAll("*")]
						.filter((each) => !each.closest('[class*="hidden"], [role=region]'))
						.filter((each) => {
							const { left, right } = each.getBoundingClientRect();
							return right > left && (right > box.right + 1 || left < box.left - 1 || right > innerWidth);
						})
						.map((each) => each.outerHTML.slice(0, 120));
				})()`);
				if (out.length > 0) console.log(`${size} ${name}: sticks out`, out);
				await browser.screenshot(join(folder, `${size}-${scheme}-${name.toLowerCase()}.png`));
			}
		}
		console.log(size, "page errors:", browser.errors, "server errors:", server.errors, server.pageErrors);
	} finally {
		await page.close(context);
	}
}
await rm(temporary, { recursive: true, force: true });
