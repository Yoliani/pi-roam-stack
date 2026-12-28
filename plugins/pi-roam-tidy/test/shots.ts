// Pictures of the plugin on a throwaway Pi: `npm run shots -- [folder]`. Needs CHROMIUM_BIN, or a Chrome it finds.
// Captains, Automations and the Machines sidebar load with it where they stand beside this folder; ALONE=1 leaves them
// out, for Pi's own sidebar. SNOOZE=1 takes those of snoozed sessions instead, beside the real Machines sidebar.
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import {
	BACKGROUND_CONTEXT as context,
	epochOf,
	MyMarks,
	type SessionId,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, OneThing, setRowFacts, Things } from "@earendil-works/pi-roam/v1/server";
import { ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	agentAsks,
	DESKTOP,
	ids,
	openPage,
	PHONE,
	person,
	TEST_MODEL_PROVIDER,
} from "@earendil-works/pi-roam/v1/testing";
import { TidyPage } from "../contract.ts";
import { Proposal } from "../proposal.ts";
import { PINNED } from "../selections.ts";
import { SNOOZED, TERMS } from "../snoozes.ts";

// No picture says who or where its maker is.
process.env.TZ = "Europe/Madrid";
const HERE = resolve(import.meta.dirname, "..");
const folder = resolve(process.argv[2] ?? "/tmp/pi-roam-tidy");
await mkdir(folder, { recursive: true });
const copies = await mkdtemp(join(tmpdir(), "tidy-plugins-"));
const work = await realpath(await mkdtemp(join(tmpdir(), "tidy-shop-")));
const alone = process.env.ALONE === "1";
const beside = ["captains", "automations", "machines-sidebar"].map((name) => resolve(HERE, `../pi-roam-${name}`));
const plugins: string[] = [];
for (const from of [HERE, ...(alone ? [] : beside)]) {
	if (!existsSync(from)) continue;
	const to = join(copies, basename(from));
	await cp(from, to, { recursive: true, filter: (path) => !/\/(node_modules|test|docs|\.git)$/.test(path) });
	plugins.push(to);
}
// Whatever hangs, this ends.
setTimeout(() => {
	console.error("shots: not done within 3 minutes");
	process.exit(1);
}, 180_000).unref();
const page = await openPage(
	{
		plugins: [TEST_MODEL_PROVIDER, ...plugins],
		as: async (server, ctx) => {
			const root = await server.host.root(async (own) => (await own.get(Things, {})).pi({}, own), ctx);
			return person(server, { name: "Ana", in: [root], role: "admin" }, ctx);
		},
		viewport: { ...DESKTOP, width: 1280 },
		colorScheme: "dark",
		allowWarnings: "pictures only",
		idleMs: 60_000,
	},
	context,
);
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
try {
	const { server, browser } = page;
	const there = async (what: string) => {
		const end = Date.now() + 30_000;
		while (Date.now() < end) {
			if ((await browser.evaluate(`Boolean(${what})`)) === true) return;
			await wait(150);
		}
		const words = await browser.evaluate("document.body.innerText.slice(0, 900)");
		throw new Error(`not within 30 s: ${what}\nThe page: ${words}\n${browser.errors.join("\n").slice(0, 2_000)}`);
	};
	const shows = (selector: string) => there(`document.querySelector(${JSON.stringify(selector)}) !== null`);
	const shot = async (name: string) => {
		await wait(900);
		await browser.screenshot(join(folder, `${alone ? "pi-" : ""}${name}.png`));
	};
	/** Says which of the plugin's own controls on a phone a thumb would miss. */
	const thumbs = async (where: string) => {
		const small = await browser.evaluate(
			`[...document.querySelectorAll("${where}")].filter((e) => e.checkVisibility() && e.getBoundingClientRect().height < 43.5).map((e) => (e.textContent || e.tagName) + " " + e.getBoundingClientRect().height).join("; ")`,
		);
		if (small !== "") console.log(`under 44 px in ${where}: ${small}`);
	};
	const press = async (selector: string) => {
		await shows(selector);
		await browser.click(selector);
	};
	const by = { kind: "person", person: page.as.person } as const;
	const root = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const project = async (name: string) => {
		const at = join(work, name);
		await mkdir(at);
		return server.host.root(async (ctx) => {
			const made = { workspace: root, name, input: { folder: ids.folder(at) }, by };
			return (await makeWorkspace(await ctx.get(Things, {}), Project, made, ctx)).workspace;
		}, context);
	};
	type State = "" | "failed" | "unseen" | "pinned";
	const session = (workspace: WorkspaceId, name: string, hours: number, state: State = ""): Promise<SessionId> =>
		server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			// Really that old: a session's worker, once started, says when it was made.
			const real = Date.now;
			const touchedAt = epochOf(real() - hours * 3_600_000);
			Date.now = () => touchedAt;
			const made = { workspace, name, input: { model: null }, by };
			const row = await makeWorkspace(things, SessionWorkspace, made, ctx)
				.then(({ workspace: at }) => at)
				.finally(() => {
					Date.now = real;
				});
			if (state === "pinned")
				await server.host.root(
					async (own) => (await own.get(MyMarks, {})).set({ workspace: row, row, mark: PINNED, value: true }, own),
					ctx,
					{ principal: page.as },
				);
			if (state === "failed" || state === "unseen") {
				const summary = {
					run: state === "failed" ? "failed" : "idle",
					busy: 0,
					answeredAt: state === "unseen" ? touchedAt : epochOf(0),
					main: ROOT_MAIN,
				} as const;
				const attention = state === "failed" ? "failed" : "none";
				await setRowFacts(things, SessionWorkspace, { row, touchedAt, attention, summary }, ctx);
			}
			return sessionOf(row);
		}, context);

	const webshop = await project("webshop");
	const docs = await project("docs");
	const chat = await session(webshop, "Clean up the shop", 0);
	const names = [
		"Checkout: keep the cart after sign-in",
		"Why does the build take nine minutes on the small machine and four on mine",
		"Prices with two currencies",
		"Search: typos",
		"Order mails in Spanish",
		"Try the new image service",
		"Refund button",
		"Tidy the test data",
		"Slow product page",
	];
	const shop: SessionId[] = [];
	for (const [index, name] of names.entries()) shop.push(await session(webshop, name, 30 + index * 27));
	const unseen = await session(webshop, "Stock levels report", 49, "unseen");
	await session(webshop, "Second look at the discounts", 75, "unseen");
	await session(webshop, "Import from the old shop", 98, "failed");
	await session(webshop, "Design notes", 200, "pinned");
	for (const [index, name] of ["Rewrite the setup guide", "Broken links", "Glossary"].entries())
		await session(docs, name, 40 + index * 100);
	await session(root, "What is new in the last release", 90);

	const pageThing = await server.host.root(
		async (ctx) => (await ctx.get(OneThing, { kind: TidyPage.name })).thing.value,
		context,
	);
	const address = `/at/w/${root}/t/${pageThing}?app=${CodingApp}`;
	const list = (at: string) => `${at}${at.includes("?") ? "&" : "?"}modal=edgardo.tidy.archive`;

	if (process.env.SNOOZE) {
		const snooze = (id: SessionId, terms: object) =>
			server.host.root(
				async (ctx) => {
					const row = id as string as WorkspaceId;
					const marks = await ctx.get(MyMarks, {});
					await marks.set({ workspace: row, row, mark: TERMS, value: JSON.stringify(terms) }, ctx);
					await marks.set({ workspace: row, row, mark: SNOOZED, value: true }, ctx);
				},
				context,
				{ principal: page.as },
			);
		const later = new Date();
		later.setDate(later.getDate() + 7);
		later.setHours(9, 0, 0, 0);
		const until = (time: number) => ({ kind: "until", at: Date.now(), until: time, answered: 0 });
		await snooze(shop[2]!, until(later.getTime()));
		await snooze(shop[3]!, until(0));
		await snooze(shop[4]!, { kind: "back", why: "time" });
		const both = async (name: string) => {
			for (const scheme of ["light", "dark"] as const) {
				await browser.colorScheme(scheme);
				await shot(`${name}-${scheme}`);
			}
		};
		const toLook = () =>
			browser.evaluate(`document.querySelector('[data-tidy-group="look"]').scrollIntoView({ block: "start" })`);
		await page.open(`${list(address)}/place/${webshop}`);
		await shows('[data-tidy-why="snoozed"]');
		// Known to that sidebar too, by the same marks.
		await shows('[data-snoozed-count="2"]');
		await toLook();
		await both("list");
		const input = { sessions: [shop[0]!, shop[2]!, shop[4]!] };
		await agentAsks(server.host, chat, Proposal, { input, why: "You asked me to clean up the shop." }, context);
		await page.open(`/at/w/${chat}?app=${CodingApp}`);
		await shows('[data-tidy-proposal] [data-tidy-why="snoozed"]');
		await both("card");
		await browser.size({ ...PHONE, width: 402, height: 874 });
		await shot("card-phone");
		await page.open(`${list(address)}/place/${webshop}`);
		await shows('[data-tidy-why="snoozed"]');
		await toLook();
		await both("list-phone");
		await page.open(address);
		await press("[data-tidy-edit]");
		await browser.evaluate(
			`(() => { const days = document.querySelector("[data-tidy-days]"); days.focus(); days.select(); document.execCommand("insertText", false, "3"); })()`,
		);
		await shows('[data-tidy-group="stays"] [data-tidy-why="snoozed"]');
		await browser.evaluate(`document.querySelector('[data-tidy-group="stays"] button').click()`);
		await browser.evaluate(`document.querySelector('[data-tidy-why="snoozed"]').scrollIntoView({ block: "center" })`);
		await shot("rule-phone");
		await page.close(context);
		await rm(copies, { recursive: true, force: true });
		await rm(work, { recursive: true, force: true });
		process.exit(0);
	}
	await page.open(address);
	await shows("[data-tidy-rail]");
	await shows("[data-tidy-edit]");
	await shot("page-empty");
	await press("[data-tidy-edit]");
	await browser.evaluate(
		`(() => { const days = document.querySelector("[data-tidy-days]"); days.focus(); days.select(); })()`,
	);
	await browser.evaluate(`document.execCommand("insertText", false, "4")`);
	await shows("[data-tidy-would]");
	await shot("rule");
	await browser.evaluate(`document.querySelector('[data-tidy-group="stays"] button').click()`);
	await shot("rule-stays");
	await page.open(address);
	// From a machine, where the Machines sidebar is; else from a project's own menu.
	if (!alone) {
		await press("[data-machine-new]");
		await shows("[data-machine-action]");
		await shot("menu-machine");
		await press("[data-machine-action]");
	} else {
		await page.open(`${list(address)}/place/${webshop}`);
	}
	await shows("[data-tidy-pick]");
	await shot("list");
	await browser.colorScheme("light");
	await shot("list-light");
	await browser.evaluate(`document.querySelector('[data-tidy-group="look"]').scrollIntoView({ block: "start" })`);
	await shot("list-look");
	await press("[data-tidy-archive]:not([disabled])");
	await shows('[data-tidy-job="under-way"]');
	await shot("archiving");
	await shows('[data-tidy-job="over"]');
	await shot("archived");
	await browser.colorScheme("dark");

	await page.open(address);
	await press("[data-tidy-done]");
	await shows("[data-tidy-archived]");
	await shot("sidebar");
	await press("[data-tidy-edit]");
	await press("[data-tidy-on]:not([disabled])");
	await shows('[data-tidy-rule="on"]');
	await wait(2_500);
	await shot("history");
	await browser.colorScheme("light");
	await shot("history-light");

	const more: SessionId[] = [];
	for (const [index, name] of ["Newsletter draft", "Compare payment fees", "Old banner"].entries())
		more.push(await session(webshop, name, 26 + index * 9));
	const input = { sessions: [...more, unseen] };
	await agentAsks(server.host, chat, Proposal, { input, why: "You asked me to clean up the shop." }, context);
	await page.open(`/at/w/${chat}?app=${CodingApp}`);
	await shows("[data-tidy-approve]");
	await shot("card");
	await browser.size({ ...PHONE, width: 402, height: 874 });
	await shot("card-phone");
	await page.open(address);
	await shows("[data-tidy-page]");
	await shot("page-phone");
	await press("[data-tidy-edit]");
	await shows("[data-tidy-would]");
	await shot("rule-phone");
	await thumbs("[data-tidy-page] button, [data-tidy-page] input");
	await page.open(list(address));
	await shows("[data-tidy-pick]");
	await shot("list-phone");
	await thumbs("[data-tidy-list] button, [data-tidy-list] label");
	await page.open(address);
	await press("[data-coding-rail-open]");
	await there(`document.querySelector("[data-tidy-done]")?.checkVisibility() === true`);
	await browser.click("[data-tidy-done]");
	await browser.evaluate(`document.querySelector("[data-tidy-all]")?.scrollIntoView({ block: "end" })`);
	await shot("sidebar-phone");
	await thumbs("[data-tidy-rail] button, [data-tidy-rail] a");
} finally {
	await page.close(context);
	await rm(copies, { recursive: true, force: true });
	await rm(work, { recursive: true, force: true });
}
