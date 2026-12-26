// Pictures of the main steps on a throwaway Pi with a scripted model, on a desktop and a phone:
// `CHROMIUM_BIN=<chromium> npm run shots -- [folder] [--beside=<plugin folder>]...`. `--beside` loads one more plugin,
// to see them together. Your own Pi is never touched. It fails if a page or the server reports an error.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { ACTION, FIELD, FORM, LIST, openChat, PLAN, SECOND } from "./chat.ts";

const args = process.argv.slice(2);
const folder = resolve(args.find((arg) => !arg.startsWith("--")) ?? "/tmp/pi-roam-annotations");
const beside = args.filter((arg) => arg.startsWith("--beside=")).map((arg) => resolve(arg.slice("--beside=".length)));
await mkdir(folder, { recursive: true });
const wrong: string[] = [];

for (const [size, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	const chat = await openChat({
		viewport,
		beside,
		script: [PLAN, SECOND, "Changed: a week instead of a day, and pages of 1000. No new tables."],
		colorScheme: "dark",
		allowWarnings: "pictures only",
	});
	const { browser } = chat;
	let step = 0;
	const shot = async (name: string) => {
		step++;
		for (const scheme of ["dark", "light"] as const) {
			await browser.colorScheme(scheme);
			await new Promise((done) => setTimeout(done, 700));
			await browser.screenshot(join(folder, `${size}-${step}-${name}-${scheme}.png`));
		}
		await browser.colorScheme("dark");
	};
	try {
		await chat.openSession(await chat.makeSession("Order export"));
		await chat.say("Plan the order export, and keep it simple", 1);
		await chat.say("Go ahead", 2);
		await chat.select("Read the orders", "as CSV");
		await browser.settled(ACTION);
		await shot("select");
		await browser.click(ACTION);
		await browser.settled(FORM);
		await browser.type(`${FORM} textarea`, "Use pages of 1000.");
		await shot("write");
		await browser.click(`${FORM} button:last-of-type`);
		await browser.wait(`document.querySelector(${JSON.stringify(FORM)}) === null`);
		await chat.select("keep it simple");
		await chat.comment("By this I meant: no new tables.");
		await chat.select("a day", "a day", 1);
		await chat.comment("Make it a week.");
		await shot("collected");
		await browser.click("[data-annotations-toggle]");
		await shot("list");
		await browser.click("[data-annotations-toggle]");
		await browser.type(FIELD, "Please change these");
		await browser.click("[data-composer-send]");
		await browser.wait(`document.querySelectorAll('[data-transcript-answer="final"]').length === 3`);
		await browser.wait(`document.querySelector(${JSON.stringify(LIST)}) === null`);
		await browser.click("[data-transcript-to-end] button");
		await shot("sent");
		for (const error of [...browser.errors, ...chat.server.errors, ...chat.server.pageErrors])
			wrong.push(`${size}: ${String(error)}`);
	} finally {
		await chat.close();
	}
}
assert.deepEqual(wrong, []);
process.exit(0);
