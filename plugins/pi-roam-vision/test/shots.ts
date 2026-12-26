// Pictures of the settings and of a call in a chat, on a throwaway Pi with scripted models:
// `CHROMIUM_BIN=<chromium> npm run shots -- [folder]`. Your own Pi is never touched, and no model is asked.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, openPage, owner, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { VisionKind } from "../contract.ts";
import { LOOK_TOOL } from "../plugin.ts";
import { pluginCopy } from "./plugin-copy.ts";
import { furnish } from "./world.ts";

const folder = resolve(process.argv[2] ?? "/tmp/pi-roam-vision");
await mkdir(folder, { recursive: true });
const wrong: string[] = [];
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

for (const [size, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	const temporary = await realpath(await mkdtemp(join(tmpdir(), "vision-")));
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
		await wait(700);
		await browser.screenshot(join(folder, `${size}-${what}.png`));
	};
	const both = async (what: string) => {
		for (const scheme of ["dark", "light"] as const) {
			await browser.colorScheme(scheme);
			await shot(`${what}-${scheme}`);
		}
	};
	const agent = await browser.evaluate<string>("navigator.userAgent");
	const speak = (acceptLanguage: string) =>
		browser.call("Emulation.setUserAgentOverride", { userAgent: agent, acceptLanguage });
	try {
		const w = await furnish(server, page.as, temporary);
		const vision = await (await server.client(page.as, context)).get(
			VisionKind.contract,
			{ workspace: w.pi, thing: w.vision },
			context,
		);
		const settings = `/at/w/${w.pi}/t/${w.vision}/settings`;
		await page.open(settings);
		await browser.wait(`document.querySelector("[data-vision-where]") !== null`);
		await both("settings");
		await vision.setModel!({ model: { provider: w.provider, model: "eyes-plan" as never } }, context);
		await browser.wait(`document.querySelector("[data-providers-model-trigger]") !== null`);
		await shot("chosen");
		await browser.click("[data-providers-model-trigger]");
		await shot("models");
		await vision.setModel!({ model: { provider: w.provider, model: "gone" as never } }, context);
		await page.open(settings);
		await browser.wait(`document.body.innerText.includes("isn't offered here any more")`);
		await shot("gone");
		await vision.setModel!({ model: null }, context);

		const session = await w.session();
		await writeFile(join(temporary, "save-dialog.png"), await browserPicture(browser));
		await page.open(`/at/w/${session}`);
		await browser.wait(`document.querySelector("[data-composer-field] [contenteditable]") !== null`);
		const call = JSON.stringify({ paths: ["save-dialog.png"], question: "show me exactly what the dialog says" });
		await w.say(session, `call ${LOOK_TOOL} ${call}`);
		await browser.wait(`document.body.innerText.includes("disk full")`);
		await both("chat");
		await browser.click("[data-transcript-activity]");
		await both("step");
		await speak("es-ES");
		await page.open(settings);
		await browser.wait(`document.body.innerText.includes("Elegir el modelo")`);
		await shot("settings-es");
		await page.open(`/at/w/${session}`);
		await browser.wait(`document.body.innerText.includes("disk full")`);
		await shot("chat-es");
		for (const error of [...browser.errors, ...server.errors, ...server.pageErrors])
			wrong.push(`${size}: ${String(error)}`);
	} finally {
		await page.close(context);
		await rm(temporary, { recursive: true, force: true });
	}
}
assert.deepEqual(wrong, []);

/** A picture to look at: the page itself. */
async function browserPicture(browser: Awaited<ReturnType<typeof openPage>>["browser"]): Promise<Buffer> {
	const { data } = (await browser.call("Page.captureScreenshot", { format: "png" })) as { readonly data: string };
	return Buffer.from(data, "base64");
}
