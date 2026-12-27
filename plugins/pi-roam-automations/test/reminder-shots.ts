// Pictures of the reminders on a throwaway Pi with a scripted model: `npm run shots:reminders -- [folder]`. Needs
// CHROMIUM_BIN, or a Chrome it finds.
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
	BACKGROUND_CONTEXT as context,
	epochNow,
	type SessionId,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	DESKTOP,
	ids,
	openPage,
	PHONE,
	person,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { AutomationsPage } from "../contract.ts";
import { Mine } from "../own.ts";
import { ReminderStore } from "../reminder-store.ts";
import type { ReminderWhen } from "../when.ts";
import { pluginCopy } from "./pi.ts";

// No picture says who or where its maker is.
process.env.TZ = "Europe/Madrid";
const ZONE = "Europe/Madrid";

const folder = resolve(process.argv[2] ?? "/tmp/reminders-shots");
await mkdir(folder, { recursive: true });
const plugin = await pluginCopy();
const work = await realpath(await mkdtemp(join(tmpdir(), "shop-")));
const page = await openPage(
	{
		plugins: [TEST_MODEL_PROVIDER, plugin],
		as: async (server, ctx) => {
			const root = await server.host.root(async (own) => (await own.get(Things, {})).pi({}, own), ctx);
			return person(server, { name: "Ana", in: [root], role: "admin" }, ctx);
		},
		viewport: { ...DESKTOP, width: 1280 },
		colorScheme: "light",
		allowWarnings: "pictures only",
		idleMs: 60_000,
	},
	context,
);
setTimeout(() => {
	console.error("shots: not done within 3 minutes", page.browser.errors);
	process.exit(1);
}, 180_000).unref();
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
try {
	const { server, browser } = page;
	const by = { kind: "person", person: page.as.person } as const;
	const shot = async (name: string) => {
		await wait(1_000);
		await browser.screenshot(join(folder, `${name}.png`));
	};
	const there = (what: string) => browser.wait(`document.querySelector('${what}') !== null`);
	const root = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const make = <K>(kind: K, workspace: WorkspaceId, name: string, input: object) =>
		server.host.root(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						kind as typeof Project,
						{ workspace, name, input, by } as never,
						ctx,
					)
				).workspace,
			context,
		);
	const webshop = await make(Project, root, "webshop", { folder: ids.folder(work) });
	const day = (ahead: number) => new Date(Date.now() + ahead * 24 * 60 * 60_000).toISOString().slice(0, 10);
	const call = {
		text: "Call the bank about the new card",
		when: { kind: "once", day: day(1), time: "09:00", zone: ZONE },
	};
	const model = {
		provider: await testModelProvider(
			server,
			{
				workspace: root,
				by: page.as,
				name: "Desk",
				script: [
					callAnswer("codemode", {
						code: `return await tools.edgardo__automations__tools__remind_person(${JSON.stringify(call)})`,
					}),
					"I put it on a card: press Set reminder, and it shows tomorrow at nine.",
				],
			},
			context,
		),
		model: ids.model("faux-1"),
		thinking: "off" as const,
	};
	const desk = sessionOf(await make(SessionWorkspace, webshop, "Payments", { model }));
	const link = await server.client(page.as, context);
	for (const [name, when] of [
		["Open pull requests", { kind: "clock", time: "09:00", days: ["mon", "tue", "wed", "thu", "fri"], zone: ZONE }],
		["Nightly checks", { kind: "every", minutes: 360 }],
	] as const)
		await link.root(async (ctx) => {
			const draft = {
				name,
				task: "Look, and tell me what waits for me.",
				when: when as never,
				target: { kind: "new", place: webshop, location: null, model } as const,
				archive: true,
			};
			await (await ctx.get(Mine, {})).make({ draft }, ctx);
		}, context);
	const remind = (text: string, when: ReminderWhen, session: SessionId | "" = "") =>
		server.host.root(async (ctx) => {
			const made = { person: page.as.person, session: session as SessionId, text, when, request: text };
			await (await ctx.get(ReminderStore, {})).add({ ...made, now: epochNow() }, ctx);
		}, context);
	const pageThing = await server.host.root(
		async (ctx) => (await ctx.get(OneThing, { kind: AutomationsPage.name })).thing.value,
		context,
	);
	const address = (...piece: string[]) =>
		`/at/w/${root}/t/${pageThing}${piece.length === 0 ? "" : `/-/${piece.join("/")}`}?app=${CodingApp}`;

	await page.open(address("reminder", "new"));
	await there("[data-reminder-form]");
	await browser.type("[data-reminder-form] input", "Call the bank about the new card");
	await shot("1-add");
	await browser.click('[data-automation-way="clock"]');
	await shot("2-add-repeating");

	await remind("Send Ben the invoice", { kind: "once", day: day(-1), time: "16:00", zone: ZONE }, desk);
	await remind("Water the plants", { kind: "once", day: day(-1), time: "18:30", zone: ZONE });
	await remind("Pay the rent", { kind: "clock", time: "10:00", days: ["mon"], zone: ZONE });
	await remind("Book the dentist", { kind: "once", day: day(4), time: "09:00", zone: ZONE });
	await page.open(address());
	await there("[data-reminders-due]");
	await shot("3-due-page-and-sidebar");
	await browser.colorScheme("dark");
	await shot("4-due-dark");
	await browser.colorScheme("light");

	await server.host.root(async (ctx) => {
		const said = {
			text: "Remind me tomorrow at 9 to call the bank about the new card.",
			author: { ...by, name: "Ana" },
		};
		// As in a session nobody can be sure a person began: an agent's.
		const { AutomationStore } = await import("../store.ts");
		const born = { run: "none" as never, session: desk, conversation: "1" as never, born: true, now: epochNow() };
		await (await ctx.get(AutomationStore, {})).sending(born, ctx);
		await (await ctx.get(SessionControl, { session: desk })).send({ ...said, requestId: "ask" }, ctx);
	}, context);
	await page.open(`/at/w/${desk}?app=${CodingApp}`);
	await there("[data-reminder-approve]:not([disabled])");
	await shot("5-proposal");
	await browser.click("[data-coding-rail-collapse]");
	await there("[data-coding-compact-top] [data-reminders-bell]");
	await shot("6-sidebar-collapsed");
	await browser.click("[data-coding-rail-collapse]");

	await browser.size(PHONE);
	await page.open(`/at/w/${desk}?app=${CodingApp}`);
	await there("[data-title-bar] [data-reminders-bell]");
	await shot("7-phone-in-a-session");
	await browser.click("[data-coding-rail-open]");
	await browser.wait(`document.querySelector("[data-reminders-due]")?.checkVisibility() === true`);
	await shot("8-phone-sidebar");
	await page.open(address());
	await there("[data-reminder]");
	await shot("9-phone-page");
	await page.open(address("reminder", "new"));
	await there("[data-reminder-form]");
	await shot("10-phone-add");
} finally {
	await page.close(context);
	await rm(join(plugin, ".."), { recursive: true, force: true });
	await rm(work, { recursive: true, force: true });
}
