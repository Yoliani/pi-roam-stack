// Pictures of an automation that runs a command first, on a throwaway Pi with a scripted model and invented names:
// `npm run shots:commands -- [folder]`. Needs CHROMIUM_BIN, or a Chrome it finds.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { userInfo } from "node:os";
import { join, resolve } from "node:path";
import { BACKGROUND_CONTEXT as context, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	DESKTOP,
	ids,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { AutomationsPage } from "../contract.ts";
import { type AutomationId, type Command, Mine } from "../own.ts";
import { eventually, pluginCopy } from "./pi.ts";

process.env.TZ = "Europe/Madrid";
const folder = resolve(process.argv[2] ?? "/tmp/command-shots");
await mkdir(folder, { recursive: true });
const plugin = await pluginCopy();
setTimeout(() => {
	console.error("shots: not done within 5 minutes");
	process.exit(1);
}, 300_000).unref();
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const wrong: string[] = [];
const ANSWER = {
	en: "The shop answers again. Its disk was full: I found 40 GB of old build output and told you in the session which folders you can delete.",
	es: "La tienda responde de nuevo. El disco estaba lleno: encontré 40 GB de compilaciones antiguas y te dije en la sesión qué carpetas puedes borrar.",
} as const;
const NAMES = { en: ["Shop health", "New prices"], es: ["Salud de la tienda", "Precios nuevos"] } as const;
const TASKS = {
	en: "The shop's health check failed. Find out why and tell me what to do. Change nothing.",
	es: "Falló la comprobación de la tienda. Averigua por qué y dime qué hacer. No cambies nada.",
} as const;

for (const [size, viewport, language] of [
	["desktop", { ...DESKTOP, width: 1280 }, "en"],
	["phone", PHONE, "es"],
] as const) {
	const work = await realpath(await mkdtemp("/tmp/shop-"));
	await writeFile(
		join(work, "health.sh"),
		'echo "GET /health"; [ -e up ] && echo "200 OK" || { echo "503 no space left on device"; exit 1; }\n',
	);
	await writeFile(join(work, "up"), "");
	const page = await openPage(
		{
			plugins: [TEST_MODEL_PROVIDER, plugin],
			as: owner,
			viewport,
			colorScheme: "light",
			allowWarnings: "pictures only",
			idleMs: 60_000,
		},
		context,
	);
	try {
		const { server, browser } = page;
		const by = { kind: "person", person: page.as.person } as const;
		await browser.call("Emulation.setUserAgentOverride", {
			userAgent: await browser.evaluate<string>("navigator.userAgent"),
			acceptLanguage: language,
		});
		const shot = async (name: string) => {
			await wait(900);
			for (const scheme of ["light", "dark"] as const) {
				await browser.colorScheme(scheme);
				await wait(250);
				// The owner of a test's Pi has the name of this machine's account: none of it in a picture.
				await browser.evaluate(`(() => {
					const me = ${JSON.stringify(userInfo().username)};
					for (const each of document.querySelectorAll("*"))
						if (each.childElementCount === 0 && each.textContent === me.slice(0, 1).toUpperCase()) each.textContent = "A";
					const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
					while (texts.nextNode()) {
						const said = texts.currentNode.data.replace(new RegExp(me, "gi"), "Alex");
						if (said !== texts.currentNode.data) texts.currentNode.data = said;
					}
				})()`);
				const out = await browser.evaluate<string[]>(`[...document.querySelectorAll("[data-automations-page] *")]
					.filter((each) => each.getBoundingClientRect().right > innerWidth + 1).map((each) => each.outerHTML.slice(0, 120))`);
				if (out.length > 0) wrong.push(`${size} ${name}: ${out[0]}`);
				await browser.screenshot(join(folder, `${size}-${scheme}-${name}.png`));
			}
			await browser.colorScheme("light");
		};
		const there = (what: string) => browser.wait(`document.querySelector('${what}') !== null`);
		const root = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const make = (kind: typeof Project | typeof SessionWorkspace, at: WorkspaceId, name: string, input: object) =>
			server.host.root(
				async (ctx) =>
					(
						await makeWorkspace(
							await ctx.get(Things, {}),
							kind as typeof Project,
							{ workspace: at, name, input, by } as never,
							ctx,
						)
					).workspace,
				context,
			);
		const webshop = await make(Project, root, "webshop", { folder: ids.folder(work) });
		const pageThing = await server.host.root(
			async (ctx) => (await ctx.get(OneThing, { kind: AutomationsPage.name })).thing.value,
			context,
		);
		const address = (...piece: string[]) =>
			`/at/w/${root}/t/${pageThing}${piece.length === 0 ? "" : `/-/${piece.join("/")}`}?app=${CodingApp}`;
		const model = {
			provider: await testModelProvider(
				server,
				{ workspace: root, by: page.as, name: "Desk", script: [ANSWER[language]] },
				context,
			),
			model: ids.model("faux-1"),
			thinking: "off" as const,
		};
		const desk = sessionOf(await make(SessionWorkspace, webshop, "Shop desk", { model }));
		const machine = await server.host.root(
			async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId,
			context,
		);
		const command = (line: string, wakes: Command["wakes"]): Command => ({
			line,
			location: { machine, folder: work },
			wakes,
			text: "",
			seconds: 60,
		});
		const link = await server.client(page.as, context);
		type Ctx = Parameters<Parameters<typeof link.root>[0]>[0];
		const heldOf = (ctx: Ctx) => ctx.get(Mine, {});
		const mine = <T>(act: (held: Awaited<ReturnType<typeof heldOf>>, ctx: Ctx) => Promise<T>) =>
			link.root(async (ctx) => act(await heldOf(ctx), ctx), context);
		const made: AutomationId[] = [];
		for (const [index, what] of [command("sh health.sh", "fails"), command("cat prices.csv", "differs")].entries())
			made.push(
				await mine(async (held, ctx) => {
					const draft = {
						name: NAMES[language][index]!,
						task: TASKS[language],
						when: { kind: "every", minutes: 30 } as const,
						target: { kind: "session", session: desk } as const,
						archive: true,
						command: what,
					};
					return (await held.make({ draft }, ctx)).automation;
				}),
			);
		const check = async (of: number) => {
			const { run } = await mine((held, ctx) => held.runNow({ automation: made[of]! }, ctx));
			await eventually("the end of a check", () =>
				mine(async (held, ctx) => {
					const { runs } = await held.runs({ automation: made[of]! }, ctx);
					const [last] = runs;
					return last?.endedAt !== 0 && (last?.run === run || last?.state === "quiet");
				}),
			);
		};
		for (let turn = 0; turn < 6; turn++) await check(0);
		await rm(join(work, "up"));
		await check(0);
		await writeFile(join(work, "up"), "");
		for (let turn = 0; turn < 3; turn++) await check(0);
		await mine((held, ctx) =>
			held.change({ automation: made[1]!, command: command("cat prices.csv", "succeeds") }, ctx),
		);
		await page.open(address(made[0]!, "edit"));
		await there("[data-automation-try]");
		await browser.wait(`document.querySelector("[data-automation-preview]") !== null`);
		const see = (what: string, block = "center") =>
			browser.evaluate(`document.querySelector('${what}').scrollIntoView({ block: "${block}" })`);
		await see('[data-automation-way="command"]', "start");
		await shot("1-form");
		await browser.click("[data-automation-try]");
		await there("[data-automation-tried]");
		await see("[data-automation-tried]");
		await shot("2-form-tried");
		await browser.click("[data-automation-wakes]");
		await wait(400);
		await shot("3-form-when");
		await page.open(address());
		await browser.wait(`document.querySelectorAll("[data-automation]").length === 2`);
		await shot("4-list");
		await page.open(address(made[0]!));
		await there("[data-automation-checks]");
		await shot("5-one");
		await see("li[data-automation-checks]:last-child");
		await shot("6-history");
		await rm(work, { recursive: true, force: true });
		for (let turn = 0; turn < 3; turn++) await check(1);
		await page.open(address(made[1]!));
		await there("[data-automations-page=one] [data-standing=look]");
		await shot("7-paused");
		if (browser.errors.length > 0) wrong.push(browser.errors.join("\n").slice(0, 500));
	} finally {
		await page.close(context);
		await rm(work, { recursive: true, force: true });
	}
}
await rm(join(plugin, ".."), { recursive: true, force: true });
assert.deepEqual(wrong, []);
console.log(folder);
