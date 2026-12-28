// Pictures of the main screens on a throwaway Pi with a scripted model and invented keys:
// `CHROMIUM_BIN=<chromium> npm run shots -- [folder] [--beside=<plugin folder>]`. `--beside`, as often as needed, loads
// one more plugin. Your own Pi is never touched. It walks the whole way (an agent asks, the owner saves, a command runs) and
// fails, once all pictures are taken, if something sticks out of its screen, the page reports an error, or the value
// saved is anywhere on the page afterwards.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { join, resolve } from "node:path";
import { BACKGROUND_CONTEXT as context, RequestInbox, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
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
import { EVERYWHERE, OwnItems, OwnKeys, type Parts, type Scope } from "../own.ts";
import { asksOf, readerCopy } from "./pi.ts";
import { pluginCopy } from "./plugin-copy.ts";

const args = process.argv.slice(2);
const folder = resolve(args.find((arg) => !arg.startsWith("--")) ?? "/tmp/pi-roam-secrets");
const beside = args.filter((arg) => arg.startsWith("--beside=")).map((arg) => arg.slice("--beside=".length));
await mkdir(folder, { recursive: true });
const temporary = await realpath(await mkdtemp(join(tmpdir(), "secrets-shots-")));
const plugins = [TEST_MODEL_PROVIDER, await pluginCopy(resolve(import.meta.dirname, ".."), temporary)];
plugins.push(await readerCopy(temporary, "reader"));
for (const each of beside) plugins.push(await pluginCopy(resolve(each), temporary));

const VALUE = "demo_live_4f7a1c9e2b8d6035";
const LOGIN_PASSWORD = "demo_password_7Qm2Zx9Lk4Rt";
const wrong: string[] = [];
let watchdog: NodeJS.Timeout | undefined;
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
		const add = async (name: string, about: string, scope: Scope = EVERYWHERE) =>
			(await server.client(page.as, context)).root(
				async (ctx) =>
					(await ctx.get(OwnKeys, {})).add({ name, value: `demo_${name.toLowerCase()}`, about, scope }, ctx),
				context,
			);
		const addItem = async (kind: "login" | "note", title: string, parts: Partial<Parts>) =>
			(await server.client(page.as, context)).root(async (ctx) => {
				const all = { website: "", username: "", password: "", note: "", ...parts };
				return (await (await ctx.get(OwnItems, {})).add({ kind, title, ...all }, ctx)).key;
			}, context);
		const only = (...places: WorkspaceId[]): Scope => ({ kind: "places", places });

		let last = "the start";
		// A wait of the test browser has no end of its own outside a test.
		watchdog = setTimeout(async () => {
			console.error(`${size}: nothing new for 90 seconds after ${last}`);
			await Promise.race([browser.screenshot(join(folder, `${size}-stuck.png`)), wait(5000)]);
			await Promise.race([page.close(context), wait(10_000)]);
			await rm(temporary, { recursive: true, force: true });
			process.exit(1);
		}, 90_000);
		const shot = async (name: string) => {
			last = name;
			watchdog?.refresh();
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
		if (size === "phone") {
			await browser.click("[data-coding-rail-open]");
			await there("[data-secrets-rail]");
			await wait(600);
		}
		await shot("0-sidebar");
		await browser.click("[data-secrets-rail]");
		await there("[data-secrets-none]");
		if (size === "desktop") {
			// The same from ⌘K.
			await browser.click(
				"[data-sheet-close], [data-sheet-frame] [aria-label=Close], [role=dialog] [aria-label=Close]",
			);
			await browser.wait(`document.querySelector("[data-secrets-none]") === null`);
			await openList();
		}
		await there("[data-secrets-none]");
		await shot("1-empty");
		await add("MAILER_API_KEY", "Order and gift card mails", only(shop));
		await add("MAPS_TOKEN", "Maps and routes in posts", only(blog));
		await add("OPENWEATHER_API_KEY", "Forecast for iced coffee and for trips", only(shop, blog));
		await add("REPLICATE_API_TOKEN", "Pictures");
		await add("SHIPPING_LABELS_TOKEN", "Prints shipping labels", only(shop));
		const texts =
			language === "es"
				? {
						shop: "Administración de la tienda",
						bank: "Papelería en línea",
						room: "Almacén",
						recipe: "Café frío de la casa",
						note: "Código de la puerta: 40-18-77\nLa llave de repuesto la tiene la panadería de al lado.\nAlarma: primero la tecla azul.",
						find: "tienda",
					}
				: {
						shop: "Shop admin",
						bank: "Stationery orders",
						room: "Storage room",
						recipe: "House cold brew",
						note: "Door code: 40-18-77\nThe bakery next door has the spare key.\nAlarm: press the blue key first.",
						find: "shop",
					};
		const login = {
			website: "admin.coffee-shop.example",
			username: "alex@coffee-shop.example",
			password: LOGIN_PASSWORD,
		};
		await addItem("login", texts.shop, { ...login, note: "demo_recovery_word" });
		await addItem("login", texts.bank, { username: "coffee-shop", password: "demo_paper_1Ab8Cd3E" });
		await addItem("note", texts.room, { note: texts.note });
		const recipe = await addItem("note", texts.recipe, {
			note: language === "es" ? "70 g de café por litro." : "70 g of coffee a litre.",
		});
		await browser.wait(`document.querySelectorAll("[data-secrets-key]").length === 9`);
		await shot("2-list");
		await browser.type("[data-secrets-find]", texts.find);
		await browser.wait(`document.querySelectorAll("[data-secrets-key]").length < 5`);
		await shot("2-list-search");
		await browser.evaluate(
			`document.querySelector("[data-secrets-find]").parentElement.querySelector("button")?.click()`,
		);
		await browser.wait(`document.querySelectorAll("[data-secrets-key]").length === 9`);
		const byName = (name: string) => `[data-secrets-name=${JSON.stringify(name)}]`;
		await browser.click(byName(texts.room));
		await browser.click("[data-secrets-show=note]");
		await there("[data-secrets-shown=note]");
		await shot("9-note");
		await browser.click("[data-secrets-back]");
		// The same note, changed in another tab while somebody types.
		await browser.click(byName(texts.recipe));
		await there("[data-secrets-change]");
		await wait(500);
		await browser.click("[data-secrets-change]");
		await there("[data-secrets-note-field]");
		await browser.type("[data-secrets-note-field]", language === "es" ? " Dos cubitos." : " Two ice cubes.");
		await (await server.client(page.as, context)).root(async (ctx) => {
			const items = await ctx.get(OwnItems, {});
			const { rev, title } = await items.form({ key: recipe }, ctx);
			const note = language === "es" ? "80 g de café por litro, 16 horas." : "80 g of coffee a litre, 16 hours.";
			await items.change({ key: recipe, rev, title, website: "", username: "", note }, ctx);
		}, context);
		await browser.click("[data-secrets-save]");
		await there("[data-secrets-changed]");
		await shot("15-changed");
		await browser.click("[data-secrets-take]");
		await browser.evaluate(
			`[...document.querySelectorAll("form button")].find((each) => each.nextElementSibling?.matches("[data-secrets-save]")).click()`,
		);
		await there("[data-secrets-show]");
		await browser.click("[data-secrets-back]");
		await browser.click(byName(texts.shop));
		await there("[data-secrets-shown=username]");
		await shot("10-login");
		await browser.click("[data-secrets-let]");
		await there("[data-secrets-share]");
		await browser.evaluate(`document.querySelector("[data-secrets-where] button:last-of-type").click()`);
		await there("[data-secrets-place]");
		await browser.click("[data-secrets-place='Coffee shop']");
		await wait(400);
		await shot("11-login-let");
		await browser.click("[data-secrets-share] [data-secrets-save]");
		await there("[data-secrets-shared]");
		await browser.evaluate(`document.querySelector("[data-secrets-shared]").scrollIntoView({ block: "start" })`);
		await shot("12-login-allowed");
		await browser.click("[data-secrets-back]");
		await browser.click("[data-secrets-add]");
		await there("[data-secrets-add-kind]");
		await shot("13-add");
		await browser.click("[data-secrets-add-kind=login]");
		await there("[data-secrets-title-field]");
		await browser.type("[data-secrets-title-field]", language === "es" ? "Reservas" : "Bookings");
		await browser.type("[data-secrets-website-field]", "bookings.example");
		await browser.type("[data-secrets-username-field]", "alex@coffee-shop.example");
		await browser.click("[data-secrets-generate]");
		await there("[data-secrets-generator]");
		await browser.click("[data-secrets-value-show]");
		await shot("14-login-form");
		await browser.evaluate(
			`[...document.querySelectorAll("form button")].find((each) => each.nextElementSibling?.matches("[data-secrets-save]")).click()`,
		);
		await there("[data-secrets-list]");
		await server.host.root(async (ctx) => {
			const why = language === "es" ? "Muestra el tiempo en tu inicio" : "Shows the weather on your Home";
			const plugin = await ctx.get(asksOf("reader"), {});
			for (const name of ["OPENWEATHER_API_KEY", "MAPS_TOKEN"])
				await plugin.request({ name, why, workspace: shop }, ctx);
			// In no project, and a key that isn't there yet.
			await plugin.request({ name: "NEWS_API_KEY", why }, ctx);
		}, context);
		// A plugin reads this one already: the card that offers it to one project more says so.
		await (await server.client(page.as, context)).root(async (ctx) => {
			const own = await ctx.get(OwnKeys, {});
			const { rows } = await until(own.keys, () => true, ctx);
			const { key, rev } = rows.find(({ name }) => name === "MAPS_TOKEN")!;
			await own.extend({ key, rev, plugin: "acme.routes" }, ctx);
		}, context);
		await browser.click("[data-secrets-name=OPENWEATHER_API_KEY]");
		await there("[data-secrets-page]");
		await browser.click("[data-secrets-replace]");
		await there("[data-secrets-used]");
		await browser.type("[data-secrets-value]", VALUE);
		await shot("16-replace");
		await browser.evaluate(
			`[...document.querySelectorAll("form button")].find((each) => each.nextElementSibling?.matches("[data-secrets-save]")).click()`,
		);
		await there("[data-secrets-show]");
		await browser.click("[data-secrets-show]");
		await there("[data-secrets-shown]");
		await shot("3-key");
		await browser.click("[data-secrets-back]");
		await browser.click("[data-secrets-add]");
		await browser.click("[data-secrets-add-kind=key]");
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
		if (size === "phone") {
			// The sidebar the list was opened from is still there.
			await wait(600);
			await browser.back();
			await browser.wait(`document.querySelector("[data-coding-drawer]") === null`);
			await wait(600);
		}

		await browser.type(
			"[data-composer-field] [contenteditable]",
			language === "es" ? "¿Cómo van los pagos de hoy?" : "How did today's card payments go?",
		);
		await browser.click("[data-composer-send]");
		await there("[data-secrets-request] [data-secrets-value]");
		// The answer under the card still moves it: what is typed before could land in the message box.
		await browser.wait(`document.body.innerText.includes("You can save it in the card.")`);
		await wait(1000);
		await browser.type("[data-secrets-request] [data-secrets-value]", VALUE);
		await browser.wait(
			`document.querySelector("[data-secrets-request] [data-secrets-value]").value === ${JSON.stringify(VALUE)}`,
		);
		await browser.evaluate(`document.querySelector("[data-secrets-request]").scrollIntoView({ block: "center" })`);
		await shot("5-card");
		await browser.click("[data-secrets-request] [data-secrets-save]");
		await browser.wait(`document.body.innerText.includes("1,204.50")`);
		await wait(1000);
		await shot("6-used");
		// The plugin's card, in the Inbox.
		const [ask] = await (await server.client(page.as, context)).root(async (ctx) => {
			const { rows } = await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 5 }, ctx);
			return rows.map(({ request }) => request);
		}, context);
		assert.ok(ask !== undefined, "the plugin's card waits");
		if (size === "phone") {
			await browser.click("[data-coding-rail-open]");
			await wait(600);
		}
		await browser.click("[data-coding-inbox-entry]");
		await browser.wait(`document.querySelectorAll("[data-coding-inbox-row]").length === 3`);
		await browser.click("[data-coding-inbox-row]");
		await there("[data-secrets-plugin-request]");
		await browser.wait(`document.querySelector("[data-secrets-plugin-request] [data-secrets-where]") !== null`);
		await shot("8-card-no-project");
		if (size === "phone") await browser.back();
		await wait(700);
		await browser.evaluate(`document.querySelectorAll("[data-coding-inbox-row]")[1].click()`);
		await there("[data-secrets-use]");
		await shot("7-plugin-card");
		for (const value of [VALUE, LOGIN_PASSWORD]) {
			const left = await browser.evaluate<boolean>(
				`(document.documentElement.outerHTML + [...document.querySelectorAll("input, textarea")].map((each) => each.value).join() + JSON.stringify({ ...localStorage, ...sessionStorage }) + JSON.stringify(history.state) + location.href).includes(${JSON.stringify(value)})`,
			);
			if (left) wrong.push(`${size}: a value is still on the page`);
		}
		for (const error of [...browser.errors, ...server.errors, ...server.pageErrors])
			wrong.push(`${size}: ${String(error)}`);
	} catch (error) {
		clearTimeout(watchdog);
		await browser.screenshot(join(folder, `${size}-failed.png`));
		throw error;
	} finally {
		clearTimeout(watchdog);
		await page.close(context);
	}
}
await rm(temporary, { recursive: true, force: true });
assert.deepEqual(wrong, []);
