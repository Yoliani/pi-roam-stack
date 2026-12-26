// Pictures of the plugin in a real chat, on a throwaway Pi with a scripted model:
// `CHROMIUM_BIN=<chromium> npm run shots -- [folder] [--beside=<plugin folder>]`. `--beside` loads one more plugin (a
// look). Your own Pi is never touched. It also checks what a page test can't: that everything fits its place at each
// size, that a press reaches the agent as the person's message, and that the page asks nothing of another site.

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
import { COMPOSE_TOOL } from "../contract.ts";
import { pluginCopy } from "./plugin-copy.ts";
import * as samples from "./samples.ts";

const args = process.argv.slice(2);
const folder = resolve(args.find((arg) => !arg.startsWith("--")) ?? "/tmp/pi-roam-genui");
const beside = args.find((arg) => arg.startsWith("--beside="))?.slice("--beside=".length);
const only = args.find((arg) => arg.startsWith("--only="))?.slice("--only=".length);
await mkdir(folder, { recursive: true });
const temporary = await mkdtemp(join(tmpdir(), "genui-"));
const plugins = [TEST_MODEL_PROVIDER, await pluginCopy(resolve(import.meta.dirname, ".."), temporary)];
if (beside !== undefined) plugins.push(await pluginCopy(resolve(beside), temporary));

const wrong: string[] = [];
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const { DASHBOARD, SHIPPING, BOOKING, WHAT_IF, CHARTS, QUIZ, REVIEW, SERVICES, BROKEN, HOSTILE } = samples;
// A module's exports come sorted by name: these in the order they are shown.
const shown = { SHIPPING, BOOKING, WHAT_IF, CHARTS, QUIZ, REVIEW, SERVICES, BROKEN, HOSTILE };
const DONE = "That is all of it.";

for (const [size, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	if (only !== undefined && only !== size) continue;
	const page = await openPage(
		{ plugins, as: owner, viewport, colorScheme: "light", allowWarnings: "pictures only", idleMs: 60_000 },
		context,
	);
	const { browser, server } = page;
	try {
		const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const script = [
			...Object.values(shown).map((sample) => callAnswer(COMPOSE_TOOL, sample as never)),
			DONE,
			callAnswer(COMPOSE_TOOL, DASHBOARD as never),
			"It is in the panel, and stays up to date while I work.",
		];
		const provider = await testModelProvider(server, { workspace: pi, by: page.as, script }, context);
		const session = await server.host.root(async (ctx) => {
			const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" as const } };
			const by = { kind: "person", person: page.as.person } as const;
			const made = { workspace: pi, name: "The coffee shop", input, by };
			return (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace;
		}, context);
		const field = "[data-composer-field] [contenteditable]";
		const open = async () => {
			await page.open(`/at/w/${session}?app=pi.coding`);
			await browser.wait(`document.querySelector(${JSON.stringify(field)}) !== null`);
		};
		await open();
		await browser.type(field, "Show me");
		await browser.click("[data-composer-send]");
		await browser.wait(`document.body.innerText.includes(${JSON.stringify(DONE)})`);
		await wait(1500);
		const elsewhere = await browser.evaluate<string[]>(
			`performance.getEntriesByType("resource").map(({ name }) => name).filter((name) => /^https?:/.test(name) && new URL(name).origin !== location.origin)`,
		);
		if (elsewhere.length > 0) wrong.push(`${size}: asked ${elsewhere.join(", ")}`);

		const fits = async (name: string, figure: string) => {
			const out = await browser.evaluate<string[]>(`(() => {
				const figure = ${figure};
				const box = figure.getBoundingClientRect();
				const scrolls = (each) => each.closest('[role=region], [role=tablist], [data-code], pre, [class*="hidden"], [class*="diagram"], [class*="code"]');
				return [...figure.querySelectorAll("*")]
					.filter((each) => !scrolls(each) && each.getBoundingClientRect().width > 1)
					// The line before a row of stats begins outside, cut off.
					.filter((each) => !each.matches('[data-genui-part=stats] > dl > div'))
					.filter((each) => {
						const { left, right } = each.getBoundingClientRect();
						return right > box.right + 1 || left < box.left - 1 || right > innerWidth;
					})
					.map((each) => each.outerHTML.slice(0, 140));
			})()`);
			if (out.length > 0) wrong.push(`${size} ${name} sticks out: ${out.slice(0, 3).join(" ")}`);
		};
		/** The Pi's owner is named after this computer's user: no picture shows that. */
		const shot = async (name: string) => {
			await browser.evaluate(
				`document.querySelectorAll("[data-account]").forEach((each) => { each.style.visibility = "hidden"; })`,
			);
			await browser.screenshot(join(folder, `${name}.png`));
		};
		const picture = async (name: string, figure: string) => {
			await browser.evaluate(`${figure}.scrollIntoView({ block: "center" })`);
			await wait(500);
			await shot(`${size}-${name}`);
		};
		for (const scheme of ["light", "dark"] as const) {
			await browser.colorScheme(scheme);
			for (const [at, name] of Object.keys(shown).entries()) {
				const figure = `document.querySelectorAll("[data-genui=chat]")[${at}]`;
				await fits(`${scheme} ${name}`, figure);
				await picture(`${name.toLowerCase()}-${scheme}`, figure);
			}
		}
		await browser.colorScheme("light");

		// What a person does in a part: answers, another tab, ticked rows, a point of a line.
		const names = Object.keys(shown);
		const figureOf = (name: string) => `document.querySelectorAll("[data-genui=chat]")[${names.indexOf(name)}]`;
		await browser.evaluate(`(() => {
			const press = (figure, selector, at = 0) => figure.querySelectorAll(selector)[at].click();
			const quiz = ${figureOf("QUIZ")};
			press(quiz, "fieldset:first-of-type button");
			setTimeout(() => press(quiz.querySelectorAll("fieldset")[1], "button", 2), 100);
			press(${figureOf("REVIEW")}, "[role=tab]", 1);
			press(${figureOf("REVIEW")}, "[data-genui-part=fold] button");
			press(${figureOf("SERVICES")}, "[role=checkbox]", 1);
			setTimeout(() => press(${figureOf("SERVICES")}, "[role=checkbox]", 2), 100);
			press(${figureOf("SERVICES")}, "th button", 1);
		})()`);
		await browser.wait(`${figureOf("REVIEW")}.querySelector("[data-genui-part=diagram] svg") !== null`);
		for (const name of ["QUIZ", "REVIEW", "SERVICES"]) {
			await fits(`${name} used`, figureOf(name));
			await picture(`${name.toLowerCase()}-used`, figureOf(name));
		}
		await browser.call("Emulation.setEmulatedMedia", { features: [{ name: "forced-colors", value: "active" }] });
		for (const name of ["CHARTS", "SHIPPING", "QUIZ"])
			await picture(`${name.toLowerCase()}-contrast`, figureOf(name));
		await browser.call("Emulation.setEmulatedMedia", { features: [] });
		await browser.colorScheme("light");

		// A press: the pick goes to the agent as the person's message.
		const first = `document.querySelectorAll("[data-genui=chat]")[0]`;
		await browser.evaluate(`${first}.querySelectorAll("[role=radio]")[0].click()`);
		await wait(200);
		await browser.evaluate(
			`[...${first}.querySelectorAll("button")].find((each) => each.textContent === "Plan it").click()`,
		);
		await browser.wait(`document.body.innerText.includes("Which one should the shop offer first?\\nPostal parcel")`);
		await browser.wait(`document.body.innerText.includes("stays up to date while I work")`);
		await wait(1500);
		await shot(`${size}-answered`);
		if (size === "phone") {
			await browser.evaluate(`document.querySelector("[data-genui=opener]").click()`);
		}
		await browser.wait(`document.querySelector("[data-genui=panel]") !== null`);
		await wait(1000);
		await fits("panel", `document.querySelector("[data-genui=panel]")`);
		await shot(`${size}-panel-light`);
		await browser.colorScheme("dark");
		await wait(300);
		await shot(`${size}-panel-dark`);
		// The answered question, after a reload.
		await browser.colorScheme("light");
		if (size === "desktop") {
			await browser.reload();
			await browser.wait(`document.querySelectorAll("[data-genui=chat]").length > 3`);
			await wait(1500);
			await browser.evaluate(
				`document.querySelectorAll("[data-genui=chat]")[0].scrollIntoView({ block: "center" })`,
			);
			await wait(500);
			await shot(`${size}-sent`);
		}
		for (const error of [...browser.errors, ...server.errors, ...server.pageErrors])
			wrong.push(`${size}: ${String(error)}`);
	} finally {
		await page.close(context);
	}
}
await rm(temporary, { recursive: true, force: true });
assert.deepEqual(wrong, []);
