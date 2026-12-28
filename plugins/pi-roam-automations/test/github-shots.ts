// Pictures of automations that wait for GitHub, on a throwaway Pi with a scripted model, invented names and a stand-in
// for the Pull requests plugin: `npm run shots:github -- [folder]`. Needs CHROMIUM_BIN, or a Chrome it finds.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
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
import type { Happened, Looked } from "../events.ts";
import { Listeners } from "../github.ts";
import { type AutomationId, Mine } from "../own.ts";
import type { When } from "../when.ts";
import { eventually, github, pluginCopy } from "./pi.ts";

process.env.TZ = "Europe/Madrid";
const folder = resolve(process.argv[2] ?? "/tmp/github-shots");
await mkdir(folder, { recursive: true });
const plugin = await pluginCopy();
const extra = await mkdtemp(join(tmpdir(), "automations-shots-"));
await cp(fileURLToPath(new URL("fakes/pulls", import.meta.url)), join(extra, "pulls"), { recursive: true });
setTimeout(() => {
	console.error("shots: not done within 5 minutes");
	process.exit(1);
}, 300_000).unref();
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const wrong: string[] = [];
const ANSWER = {
	en: "The test `cart keeps its items` fails since the cart's id became a number. I left a comment on the pull request with the line that has to change.",
	es: "La prueba `cart keeps its items` falla desde que el id del carrito es un número. Dejé un comentario en el pull request con la línea que hay que cambiar.",
} as const;
const NAMES = {
	en: ["Red checks", "Reviews for me", "Release branch", "Old repository"],
	es: ["Comprobaciones en rojo", "Revisiones para mí", "Rama de publicación", "Repositorio antiguo"],
} as const;

for (const [size, viewport, language] of [
	["desktop", { ...DESKTOP, width: 1280 }, "en"],
	["phone", PHONE, "es"],
] as const) {
	Object.assign(github, { now: { happened: [], trouble: null } });
	const work = await realpath(await mkdtemp(join(tmpdir(), "shop-")));
	for (const beside of ["with", "without"] as const) {
		const plugins = [TEST_MODEL_PROVIDER, plugin, ...(beside === "with" ? [join(extra, "pulls")] : [])];
		const page = await openPage(
			{ plugins, as: owner, viewport, colorScheme: "light", allowWarnings: "pictures only", idleMs: 60_000 },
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
			await page.open(address("new"));
			await there('[data-automation-way="github"]');
			await browser.click('[data-automation-way="github"]');
			if (beside === "without") {
				await there("[data-automation-github]");
				await shot("5-form-without-pull-requests");
				continue;
			}
			await there('[data-automation-event="checks"]');
			const type = async (at: number, words: string) => {
				await browser.evaluate(
					`document.querySelectorAll("[data-automation-form] input")[${at}].setAttribute("data-shot", "${at}")`,
				);
				await browser.type(`[data-shot="${at}"]`, words);
			};
			await type(0, NAMES[language][0]);
			await type(1, "acme/shop");
			await browser.evaluate(
				`document.querySelector('[data-automation-event="checks"]').scrollIntoView({ block: "center" })`,
			);
			await shot("1-form");

			const model = {
				provider: await testModelProvider(
					server,
					{ workspace: root, by: page.as, name: "Desk", script: [ANSWER[language]] },
					context,
				),
				model: ids.model("faux-1"),
				thinking: "off" as const,
			};
			const desk = sessionOf(await make(SessionWorkspace, webshop, "Checks desk", { model }));
			const link = await server.client(page.as, context);
			const on = { kind: "github", host: "github.com", owner: "acme", repo: "shop", branch: "" } as const;
			const whens: When[] = [
				{ ...on, event: "checks" },
				{ ...on, event: "review" },
				{ ...on, event: "checks", branch: "release" },
				{ ...on, event: "checks", repo: "old-shop" },
			];
			const made: AutomationId[] = [];
			for (const [index, when] of whens.entries())
				made.push(
					await link.root(async (ctx) => {
						const draft = {
							name: NAMES[language][index]!,
							task: "Find out why, and say what has to change. Push nothing.",
							when,
							target: { kind: "session", session: desk } as const,
							archive: true,
						};
						return (await (await ctx.get(Mine, {})).make({ draft }, ctx)).automation;
					}, context),
				);
			const hear = (of: number, looked: Looked) =>
				server.host.root(async (ctx) => {
					const listeners = await ctx.get(Listeners, {});
					const one = (await listeners.wanted({}, ctx)).find(({ automation }) => automation === made[of]);
					await listeners.looked({ ...one!, looked }, ctx);
				}, context);
			const what = { ready: true, watched: false, at: Date.now() as never } as const;
			const pull = { number: 12, title: "Faster cart", branch: "faster-cart" };
			const url = "https://github.com/acme/shop/pull/12/checks";
			const failed = (id: string, name: string, more: Partial<Happened> = {}): Happened => ({
				...what,
				...pull,
				id,
				name,
				url,
				by: "",
				event: "checks",
				...more,
			});
			const main = { number: 0, title: "", branch: "main", url: "https://github.com/acme/shop/commit/4f1c2ab" };
			await hear(0, {
				happened: [
					failed("a", "CI / test (node 26)"),
					failed("b", "CI / lint"),
					failed("c", "Deploy / preview", main),
				],
				trouble: null,
			});
			await eventually("the run", () =>
				link.root(async (ctx) => {
					const { runs } = await (await ctx.get(Mine, {})).runs({ automation: made[0]! }, ctx);
					return runs[0]?.state === "done";
				}, context),
			);
			await hear(2, { happened: [], trouble: { kind: "signedOut", detail: "" } });
			await hear(3, { happened: [], trouble: { kind: "gone", detail: "" } });
			await page.open(address());
			await browser.wait(`document.querySelectorAll("[data-automation]").length === 4`);
			await shot("2-list");
			await page.open(address(made[0]!));
			await there("[data-automation-run]");
			await browser.evaluate(`document.querySelector("[data-automation-run]").scrollIntoView({ block: "center" })`);
			await shot("3-run-started-by-github");
			await page.open(address(made[2]!));
			await there("[data-automations-page=one] [data-standing=look]");
			await shot("4-hears-nothing");
			if (browser.errors.length > 0) wrong.push(browser.errors.join("\n").slice(0, 500));
		} finally {
			await page.close(context);
		}
	}
	await rm(work, { recursive: true, force: true });
}
await rm(join(plugin, ".."), { recursive: true, force: true });
await rm(extra, { recursive: true, force: true });
assert.deepEqual(wrong, []);
console.log(folder);
