// "Write a new title" in a session's menu in the sidebar and in the command menu, on the whole app: the two are drawn by
// Pi's own parts, which a component's page doesn't have.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, openPage, owner } from "@earendil-works/pi-roam/v1/testing";
import { pluginCopy } from "./plugin-copy.ts";
import { furnish } from "./world.ts";

it("both write a new title and give it to the session", { skip: BROWSER_SKIP }, async () => {
	const folder = await realpath(await mkdtemp(join(tmpdir(), "t-")));
	const plugins = [
		await pluginCopy(resolve(import.meta.dirname, ".."), folder),
		await pluginCopy(resolve(import.meta.dirname, "models"), folder),
	];
	const page = await openPage({ plugins, as: owner, viewport: DESKTOP, idleMs: 60_000 }, context);
	const { browser, server } = page;
	try {
		const w = await furnish(server, page.as, folder);
		const session = await w.session("Old name");
		await w.say(session, "Compare the parsers [say=First new title]");
		await page.open(`/at/w/${session}`);
		await browser.wait(`document.querySelector("[data-composer-field] [contenteditable]") !== null`);

		// The sidebar row's menu.
		const actions = `[data-coding-row="${session}"]`;
		await browser.wait(`document.querySelector(${JSON.stringify(actions)}) !== null`);
		await browser.click(`button[aria-label*="Old name"]`);
		const item = `[...document.querySelectorAll("[role=menuitem]")].find((each) => each.textContent.includes("Write a new title"))`;
		await browser.wait(`${item} !== undefined`);
		await browser.evaluate(`${item}.click()`);
		assert.equal(await w.named(session, "First new title"), "First new title");

		// The command menu.
		await w.say(session, "now only the second [say=Second new title]");
		await browser.evaluate("document.activeElement?.blur?.()");
		const key = { key: "k", code: "KeyK", windowsVirtualKeyCode: 75 };
		const held = process.platform === "darwin" ? 4 : 2;
		await browser.call("Input.dispatchKeyEvent", { ...key, type: "rawKeyDown", modifiers: held });
		await browser.call("Input.dispatchKeyEvent", { ...key, type: "keyUp" });
		await browser.wait(`document.activeElement?.tagName === "INPUT"`);
		await browser.call("Input.insertText", { text: "Write a new title" });
		const option = `[...document.querySelectorAll("[role=option]")].find((each) => each.textContent.includes("Write a new title"))`;
		await browser.wait(`${option} !== undefined`);
		await browser.evaluate(`${option}.setAttribute("data-titles-option", "")`);
		await browser.click("[data-titles-option]");
		await w.named(session, "Second new title");
		assert.deepEqual([...browser.errors, ...server.errors, ...server.pageErrors], []);
	} finally {
		await page.close(context);
		await rm(folder, { recursive: true, force: true });
	}
});
