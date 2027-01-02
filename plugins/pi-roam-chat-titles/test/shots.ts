// Pictures of the settings and of the two menus, on a throwaway Pi with scripted models:
// `CHROMIUM_BIN=<chromium> npm run shots -- [folder]`. Your own Pi is never touched, and no model is asked.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { join, resolve } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, openPage, owner, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { pluginCopy } from "./plugin-copy.ts";
import { furnish, pause } from "./world.ts";

const folder = resolve(process.argv[2] ?? "/tmp/pi-roam-chat-titles");
await mkdir(folder, { recursive: true });
const wrong: string[] = [];

const CHATS = [
	["The login button does nothing when I tap it twice on my phone, can you find out why?", "Login button double tap"],
	[
		"Quiero comparar los dos analizadores antes de elegir uno para el informe mensual",
		"Comparar los dos analizadores",
	],
	["Write the release notes for everything we changed since the last version", "Release notes since last version"],
] as const;

for (const [size, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	const temporary = await realpath(await mkdtemp(join(tmpdir(), "t-")));
	const plugins = [
		await pluginCopy(resolve(import.meta.dirname, ".."), temporary),
		await pluginCopy(resolve(import.meta.dirname, "models"), temporary),
	];
	const page = await openPage(
		{ plugins, as: owner, viewport, colorScheme: "dark", allowWarnings: "pictures only", idleMs: 60_000 },
		context,
	);
	const { browser, server } = page;
	const shot = async (what: string) => {
		await pause(700);
		// The Pi's owner is named after the OS user: not in a picture. Nor the words that script the model.
		await browser.evaluate(`(() => {
			const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
			while (texts.nextNode()) texts.currentNode.data = texts.currentNode.data.replace(new RegExp(${JSON.stringify(userInfo().username)}, "gi"), "Alex").replace(/ *\\[say=[^\\]]*\\]/g, "");
		})()`);
		await browser.screenshot(join(folder, `${size}-${what}.png`));
	};
	const agent = await browser.evaluate<string>("navigator.userAgent");
	const speak = (acceptLanguage: string) =>
		browser.call("Emulation.setUserAgentOverride", { userAgent: agent, acceptLanguage });
	try {
		const w = await furnish(server, page.as, temporary);
		const sessions = [];
		for (const [message, title] of CHATS) {
			const session = await w.session();
			await w.say(session, `${message} [say=${title}]`);
			await w.named(session, title);
			sessions.push(session);
		}
		const settings = `/at/w/${w.pi}/t/${w.settings}/settings`;
		const chat = `/at/w/${sessions[0]}`;
		for (const language of ["en", "es"] as const) {
			await speak(language === "es" ? "es-ES" : "en-US");
			await page.open(settings);
			await browser.wait(`document.querySelector("[data-titles-preferred]") !== null`);
			for (const scheme of ["dark", "light"] as const) {
				await browser.colorScheme(scheme);
				await shot(`settings-${language}-${scheme}`);
			}
			await browser.colorScheme("dark");
			if (size !== "desktop") continue;
			await page.open(chat);
			await browser.wait(`document.querySelector("[data-composer-field] [contenteditable]") !== null`);
			await browser.click(`button[aria-label*="${CHATS[0][1]}"]`);
			await browser.wait(`document.querySelector("[role=menuitem]") !== null`);
			await shot(`menu-${language}`);
			await page.open(chat);
			await browser.wait(`document.querySelector("[data-composer-field] [contenteditable]") !== null`);
			await browser.evaluate("document.activeElement?.blur?.()");
			const key = { key: "k", code: "KeyK", windowsVirtualKeyCode: 75 };
			const held = process.platform === "darwin" ? 4 : 2;
			await browser.call("Input.dispatchKeyEvent", { ...key, type: "rawKeyDown", modifiers: held });
			await browser.call("Input.dispatchKeyEvent", { ...key, type: "keyUp" });
			await browser.wait(`document.activeElement?.tagName === "INPUT"`);
			await browser.call("Input.insertText", { text: language === "es" ? "título" : "new title" });
			await shot(`command-${language}`);
		}
		for (const error of [...browser.errors, ...server.errors, ...server.pageErrors])
			wrong.push(`${size}: ${String(error)}`);
	} finally {
		await page.close(context);
		await rm(temporary, { recursive: true, force: true });
	}
}
assert.deepEqual(wrong, []);
