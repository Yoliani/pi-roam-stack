// Pictures of every drawing in a real chat, on a throwaway Pi with a scripted model:
// `CHROMIUM_BIN=<chromium> npm run shots -- [folder] [--beside=<plugin folder>]`. `--beside` loads one more plugin (a
// look). Your own Pi is never touched. It also checks what a page test can't: that all fits, that a drawing moves
// once, not after a reload nor for who asked for less motion, and that a narrow comparison keeps its options for screen
// readers. It fails once all pictures are taken, naming what is wrong.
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

/** The column headers a screen reader gets; the browser leaves out what is far off screen. */
async function columnHeaders(browser: Awaited<ReturnType<typeof openPage>>["browser"]): Promise<readonly string[]> {
	const { nodes } = (await browser.call("Accessibility.getFullAXTree")) as {
		readonly nodes: readonly {
			readonly ignored: boolean;
			readonly role?: { readonly value: string };
			readonly name?: { readonly value: string };
		}[];
	};
	return nodes.flatMap(({ ignored, role, name }) =>
		!ignored && role?.value === "columnheader" ? [name?.value ?? ""] : [],
	);
}

const DONE = "That is the conclusion.";
const wrong: string[] = [];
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
			await browser.wait(`document.querySelectorAll("[data-visual]").length === ${Object.keys(samples).length}`);
			await browser.wait(`document.body.innerText.includes(${JSON.stringify(DONE)})`);
			await wait(1500);
		};
		await drawn();
		const moved = await browser.evaluate<number>("window.moved");
		assert.ok(size === "phone" ? moved === 0 : moved > 0, `${size}: ${moved} parts moved`);
		await browser.reload();
		await drawn();
		assert.equal(await browser.evaluate(`document.querySelectorAll("[data-visual-moves]").length`), 0);
		for (const scheme of ["dark", "light", "contrast"] as const) {
			if (scheme === "contrast") {
				const forced = [{ name: "forced-colors", value: "active" }];
				await browser.call("Emulation.setEmulatedMedia", { features: forced });
			} else await browser.colorScheme(scheme);
			for (const [at, [name, sample]] of Object.entries(samples).entries()) {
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
				if (out.length > 0) wrong.push(`${size} ${scheme} ${name} sticks out: ${out.join(" ")}`);
				if ("options" in sample) {
					const headers = await columnHeaders(browser);
					for (const option of sample.options)
						if (!headers.some((header) => header.startsWith(option)))
							wrong.push(`${size} ${scheme} ${name}: no column header "${option}"`);
				}
				await browser.screenshot(join(folder, `${size}-${scheme}-${name.toLowerCase()}.png`));
			}
		}
		// The values behind their button, last: it changes the page.
		await browser.click("[data-visual=line] button[aria-expanded]");
		await wait(600);
		await browser.screenshot(join(folder, `${size}-values.png`));
		for (const error of [...browser.errors, ...server.errors, ...server.pageErrors])
			wrong.push(`${size}: ${String(error)}`);
	} finally {
		await page.close(context);
	}
}
await rm(temporary, { recursive: true, force: true });
assert.deepEqual(wrong, []);
