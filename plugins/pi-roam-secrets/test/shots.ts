// Pictures of the main screens on a throwaway Pi with a scripted model and invented keys:
// `CHROMIUM_BIN=<chromium> npm run shots -- [folder] [--beside=<plugin folder>]`. `--beside` loads one more plugin (a
// look). Your own Pi is never touched. It walks the whole way (an agent asks, the owner saves, a command runs) and
// fails, once all pictures are taken, if something sticks out of its screen, the page reports an error, or the value
// saved is anywhere on the page afterwards.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { join, resolve } from "node:path";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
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
import { EVERYWHERE, OwnKeys, type Scope } from "../own.ts";
import { pluginCopy } from "./plugin-copy.ts";

const args = process.argv.slice(2);
const folder = resolve(args.find((arg) => !arg.startsWith("--")) ?? "/tmp/pi-roam-secrets");
const beside = args.find((arg) => arg.startsWith("--beside="))?.slice("--beside=".length);
await mkdir(folder, { recursive: true });
const temporary = await realpath(await mkdtemp(join(tmpdir(), "secrets-shots-")));
const plugins = [TEST_MODEL_PROVIDER, await pluginCopy(resolve(import.meta.dirname, ".."), temporary)];
if (beside !== undefined) plugins.push(await pluginCopy(resolve(beside), temporary));

const VALUE = "demo_live_4f7a1c9e2b8d6035";
const wrong: string[] = [];
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

const TOOLS = "tools.edgardo__secrets__tools__";
const script = (code: string) => callAnswer("codemode", { code } as never);
const SCRIPT = [
	script(
		`return await ${TOOLS}request({ name: "PAYMENTS_API_KEY", why: "Read today's card payments for the shop", url: "https://dashboard.example.com/keys" });`,
	),
	"I need your payments key for that. You can save it in the card.",
	script(
		`return await ${TOOLS}run({ command: "echo \\"key $PAYMENTS_API_KEY\\"; echo '31 payments, 1,204.50 EUR'", keys: ["PAYMENTS_API_KEY"] });`,
	),
	"Today: **31 card payments**, €1,204.50 in total.",
];

for (const [size, viewport, language] of [
	["desktop", DESKTOP, "en"],
	["phone", PHONE, "es"],
] as const) {
	const page = await openPage(
		{ plugins, as: owner, viewport, colorScheme: "light", allowWarnings: "pictures only", idleMs: 60_000 },
		context,
	);
	const { browser, server } = page;
	try {
		const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const provider = await testModelProvider(server, { workspace: pi, by: page.as, script: SCRIPT }, context);
		const by = { kind: "person", person: page.as.person } as const;
		const project = (name: string) =>
			server.host.root(async (ctx) => {
				const made = { workspace: pi, name, input: { folder: ids.folder(temporary) }, by };
				return (await makeWorkspace(await ctx.get(Things, {}), Project, made, ctx)).workspace;
			}, context);
		const [shop, blog] = [await project("Coffee shop"), await project("Travel blog")];
		await project("Invoices");
		const session = await server.host.root(async (ctx) => {
			const machine = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId;
			const location = { kind: "folder", location: { machine, folder: ids.folder(temporary) } } as const;
			const input = { model: { provider, model: ids.model("faux-1"), thinking: "off" as const }, location };
			const made = { workspace: shop, name: "Today's payments", input: input as never, by };
			return (await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, made, ctx)).workspace;
		}, context);
		const add = async (name: string, about: string, scope: Scope = EVERYWHERE, elsewhere = false) =>
			(await server.client(page.as, context)).root(
				async (ctx) =>
					(await ctx.get(OwnKeys, {})).add(
						{ name, value: `demo_${name.toLowerCase()}`, about, scope, elsewhere },
						ctx,
					),
				context,
			);
		const only = (...places: WorkspaceId[]): Scope => ({ kind: "places", places });

		const shot = async (name: string) => {
			await wait(500);
			for (const scheme of ["light", "dark"] as const) {
				await browser.colorScheme(scheme);
				await wait(250);
				const out = await browser.evaluate<string[]>(`(() =>
					[...document.querySelectorAll('[data-sheet-frame] *, [role=dialog] *, [data-secrets-request] *')]
						.filter((each) => !each.closest('[class*="hidden"]'))
						.filter((each) => {
							const { left, right, width } = each.getBoundingClientRect();
							return width > 1 && (right > innerWidth + 1 || left < -1);
						})
						.map((each) => each.outerHTML.slice(0, 140)))()`);
				if (out.length > 0) wrong.push(`${size} ${scheme} ${name} sticks out: ${out.join(" ")}`);
				// The owner of a test's Pi has the name of this machine's account: none of it in a picture.
				await browser.evaluate(`(() => {
					const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
					while (texts.nextNode()) texts.currentNode.data = texts.currentNode.data.replace(new RegExp(${JSON.stringify(userInfo().username)}, "gi"), "Alex");
				})()`);
				await browser.screenshot(join(folder, `${size}-${scheme}-${name}.png`));
			}
			await browser.colorScheme("light");
		};
		const there = (selector: string) => browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);
		const openList = async () => {
			await browser.evaluate(`document.activeElement?.blur?.()`);
			await browser.call("Input.dispatchKeyEvent", {
				type: "rawKeyDown",
				key: "k",
				code: "KeyK",
				windowsVirtualKeyCode: 75,
				modifiers: process.platform === "darwin" ? 4 : 2,
			});
			await browser.call("Input.dispatchKeyEvent", {
				type: "keyUp",
				key: "k",
				code: "KeyK",
				windowsVirtualKeyCode: 75,
			});
			await there("[role=dialog] input");
			await browser.type("[role=dialog] input", language === "es" ? "Secretos" : "Secrets");
			await wait(700);
			await browser.call("Input.dispatchKeyEvent", {
				type: "rawKeyDown",
				key: "Enter",
				code: "Enter",
				windowsVirtualKeyCode: 13,
			});
			await browser.call("Input.dispatchKeyEvent", {
				type: "keyUp",
				key: "Enter",
				code: "Enter",
				windowsVirtualKeyCode: 13,
			});
		};

		await browser.call("Emulation.setUserAgentOverride", {
			userAgent: await browser.evaluate<string>("navigator.userAgent"),
			acceptLanguage: language,
		});
		await page.open(`/at/w/${session}`);
		await there("[data-composer-field] [contenteditable]");
		await openList();
		await there("[data-secrets-none]");
		await shot("1-empty");
		await add("MAILER_API_KEY", "Order and gift card mails", only(shop));
		await add("MAPS_TOKEN", "Maps and routes in posts", only(blog));
		await add("OPENWEATHER_API_KEY", "Forecast for iced coffee and for trips", only(shop, blog));
		await add("REPLICATE_API_TOKEN", "Pictures", EVERYWHERE, true);
		await add("SHIPPING_LABELS_TOKEN", "Prints shipping labels", only(shop));
		await there("[data-secrets-list]");
		await shot("2-list");
		await browser.click("[data-secrets-name=OPENWEATHER_API_KEY]");
		await there("[data-secrets-page]");
		await browser.click("[data-secrets-show]");
		await there("[data-secrets-shown]");
		await shot("3-key");
		await browser.click("[data-secrets-back]");
		await browser.click("[data-secrets-add]");
		await there("[data-secrets-name-field]");
		await browser.type("[data-secrets-name-field]", "STRIPE_TEST_KEY");
		await browser.type("[data-secrets-value]", VALUE);
		await browser.type(
			"[data-secrets-about-field]",
			language === "es" ? "Pagos, en modo de prueba" : "Payments, in test mode",
		);
		await browser.evaluate(`document.querySelector("[data-secrets-where] button:last-of-type").click()`);
		await there("[data-secrets-place]");
		await shot("4-add");
		await browser.call("Input.dispatchKeyEvent", {
			type: "rawKeyDown",
			key: "Escape",
			code: "Escape",
			windowsVirtualKeyCode: 27,
		});
		await browser.wait(`document.querySelector("[data-secrets-name-field]") === null`);

		await browser.type(
			"[data-composer-field] [contenteditable]",
			language === "es" ? "¿Cómo van los pagos de hoy?" : "How did today's card payments go?",
		);
		await browser.click("[data-composer-send]");
		await there("[data-secrets-request] [data-secrets-value]");
		await browser.type("[data-secrets-request] [data-secrets-value]", VALUE);
		await browser.evaluate(`document.querySelector("[data-secrets-request]").scrollIntoView({ block: "center" })`);
		await shot("5-card");
		await browser.click("[data-secrets-request] [data-secrets-save]");
		await browser.wait(`document.body.innerText.includes("1,204.50")`);
		await wait(1000);
		await shot("6-used");
		const left = await browser.evaluate<boolean>(
			`(document.documentElement.outerHTML + [...document.querySelectorAll("input, textarea")].map((each) => each.value).join() + JSON.stringify({ ...localStorage, ...sessionStorage }) + JSON.stringify(history.state) + location.href).includes(${JSON.stringify(VALUE)})`,
		);
		if (left) wrong.push(`${size}: the value is still on the page`);
		for (const error of [...browser.errors, ...server.errors, ...server.pageErrors])
			wrong.push(`${size}: ${String(error)}`);
	} catch (error) {
		await browser.screenshot(join(folder, `${size}-failed.png`));
		throw error;
	} finally {
		await page.close(context);
	}
}
await rm(temporary, { recursive: true, force: true });
assert.deepEqual(wrong, []);
