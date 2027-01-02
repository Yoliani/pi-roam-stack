// Pictures of a guest on a throwaway Pi with a scripted model and a fake bot: `CHROMIUM_BIN=<chromium> npm run shots --
// [folder]`, with the real Captains plugin beside this one. Desktop and phone, light and dark, English and Spanish. Every name and address in them is made up.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
	BACKGROUND_CONTEXT as context,
	idOf,
	LocaleChoice,
	Person,
	type Reference,
	type ThingId,
	ThingsList,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	DESKTOP,
	ids,
	openPage,
	owner,
	PHONE,
	person,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { GuestKind } from "../contract.ts";
import type { GuestsContext } from "../plugin.ts";
import { Captain } from "./fakes/captains/contract.ts";
import { HarnessProvider } from "./fakes/harness.ts";
import {
	chatOf,
	copyFor,
	DOOR,
	fakeBot,
	freePort,
	HOOK,
	HOOK_KEY,
	harnessCopy,
	modelCopy,
	passIn,
	vaultIn,
} from "./pi.ts";
import { pluginCopy } from "./plugin-copy.ts";
import { exportsOf, PLUGINS } from "./real.ts";

const configured = (it: Reference<typeof GuestKind.contract>) => withTicks(it, "configure");

const folder = resolve(process.argv[2] ?? "/tmp/pi-roam-guests");
await mkdir(folder, { recursive: true });
const FIELD = "[data-composer-field] [contenteditable]";
const base = await mkdtemp(join(tmpdir(), "guests-shots-"));
const bot = await fakeBot();
const port = await freePort();
const modelFolder = await modelCopy(base);
const page = await openPage(
	{
		plugins: [
			await copyFor(base, bot.port, port),
			await pluginCopy(join(PLUGINS, "pi-roam-captains"), base),
			await harnessCopy(base, modelFolder),
		],
		shipped: [modelFolder],
		as: async (server, ctx) => {
			const top = await server.host.root(async (root) => (await root.get(Things, {})).pi({}, root), ctx);
			return person(server, { name: "Sam", in: [top], role: "admin" }, ctx);
		},
		viewport: DESKTOP,
		colorScheme: "dark",
		allowWarnings: "pictures only",
		idleMs: 60_000,
	},
	context,
);
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
try {
	const { server, browser } = page;
	const by = { kind: "person", person: page.as.person } as const;
	const asServer = <T>(act: (ctx: GuestsContext) => Promise<T>) => server.host.root(act, context);
	const as = async <T>(act: (ctx: GuestsContext) => Promise<T>) =>
		(await server.client(page.as, context)).root(act, context);
	const root: WorkspaceId = await asServer(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const script = [
		"The plan: export the orders each night as CSV, keep the file for a day, and mail a link.",
		"Grace answers that herself.",
	];
	const provider = await testModelProvider(server, { workspace: root, by: page.as, script }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" as const };
	const { workspace: chat } = await asServer(async (ctx) =>
		makeWorkspace(
			await ctx.get(Things, {}),
			SessionWorkspace,
			{ workspace: root, name: "Order export", input: { model }, by },
			ctx,
		),
	);
	const made = (await asServer(async (ctx) =>
		makeThing(
			await ctx.get(Things, {}),
			GuestKind,
			{ workspace: root, name: "Grace", input: { handle: "Grace" }, by },
			ctx,
		),
	)) as unknown as { thing: ThingId };
	const configure = <T>(
		act: (it: NonNullable<ReturnType<typeof configured>>, ctx: GuestsContext) => Promise<T>,
	): Promise<T> =>
		as(async (ctx) => {
			const it = await ctx.get(GuestKind.contract, { workspace: root, thing: made.thing as never });
			return act(configured(it)!, ctx);
		});
	// Pi names the machine's owner after the account it runs under.
	const machineOwner = await owner(server, context);
	await (await server.client(machineOwner, context)).root(async (ctx) => {
		const it = await ctx.get(Person, { person: machineOwner.person });
		await withTicks(it, "rename")!.renamePerson({ name: "Alex" }, ctx);
	}, context);
	const pick = async () => {
		await browser.type(FIELD, "@Gra");
		await browser.wait(`document.querySelector('[data-suggestion="Grace"]') !== null`);
	};
	const shot = async (name: string, isWide = true) => {
		if (!isWide) await browser.size(PHONE);
		for (const scheme of ["dark", "light"] as const) {
			await browser.colorScheme(scheme);
			await wait(700);
			await browser.screenshot(join(folder, `${name}${isWide ? "" : "-phone"}-${scheme}.png`));
		}
		if (!isWide) await browser.size(DESKTOP);
	};
	const both = async (name: string) => {
		await shot(name);
		await shot(name, false);
	};
	const settled = (selector: string) => browser.wait(`document.querySelector(${JSON.stringify(selector)}) !== null`);
	const answers = (n: number) =>
		browser.wait(`document.querySelectorAll('[data-transcript-answer="final"]').length === ${n}`);

	await vaultIn(server);
	await configure((it, ctx) => it.setPort({ port }, ctx));
	const { key } = await configure((it, ctx) => it.newKey({}, ctx));
	await configure((it, ctx) => it.setAddress({ address: DOOR }, ctx));
	await configure((it, ctx) => it.setHook({ url: HOOK, key: HOOK_KEY }, ctx));
	await configure((it, ctx) => it.introduce({ about: "knows our numbers" }, ctx));

	await page.open(`/at/w/${chat}?app=${CodingApp}`);
	await settled(FIELD);
	const face = await browser.evaluate<string>(`(() => {
		const canvas = Object.assign(document.createElement("canvas"), { width: 96, height: 96 });
		const draw = canvas.getContext("2d");
		const circle = (color, x, y, r) => { draw.fillStyle = color; draw.beginPath(); draw.arc(x, y, r, 0, 7); draw.fill(); };
		circle("#c2683f", 48, 48, 48); circle("#fff", 32, 42, 9); circle("#fff", 64, 42, 9); circle("#222", 34, 43, 4); circle("#222", 66, 43, 4);
		return canvas.toDataURL("image/png");
	})()`);
	await configure((it, ctx) => it.introduce({ face }, ctx));
	await browser.type(FIELD, "Plan the nightly order export");
	await browser.click("[data-composer-send]");
	await answers(1);
	await pick();
	await browser.click('[data-suggestion="Grace"]');
	await browser.type(FIELD, " is a day long enough?");
	await browser.click("[data-composer-send]");
	await settled('[data-guest-here="working"]');
	await answers(2);
	await both("1-dots");
	const use = (call: string, text: string) =>
		fetch(`http://127.0.0.1:${port}/mcp`, {
			method: "POST",
			headers: { authorization: `Bearer ${key}` },
			body: JSON.stringify({
				jsonrpc: "2.0",
				id: 1,
				method: "tools/call",
				params: { name: "pi_answer", arguments: { call, text } },
			}),
		});
	await use(
		passIn((await bot.call(1)).context),
		"Not quite. One in five people opens the mail **after more than a day**.\n\n- Keep the file for three days.\n- Say in the mail until when the link works.",
	);
	await settled("[data-guest-post]");
	await settled('[data-guest-here="answered"]');
	await both("2-chat-at-rest");
	bot.status = 401;
	await pick();
	await browser.click('[data-suggestion="Grace"]');
	await browser.type(FIELD, " and weekends?");
	await browser.click("[data-composer-send]");
	await settled('[data-guest-here="failed"]');
	await both("3-not-reached");

	// A guest that writes to a captain: its message, the captain's answer to it, and what the captain tells its person.
	bot.status = 200;
	const answer = `return await tools.edgardo__guests__guest__answer({ message: "$LETTER", text: "The export runs at two each night and has not failed this month." })`;
	const helm = await testModelProvider(
		server,
		{
			workspace: root,
			by: page.as,
			name: "Helm",
			script: [
				"It runs at two each night. The last ten runs went through, the longest in **four minutes**.",
				callAnswer("bash", { command: "orders keep-files --days 7" }),
				callAnswer("codemode", { code: answer }),
				"Grace asked how the export does, and I told it. It also wants the files kept for **a week instead of three days**. You didn't ask for that, so I changed nothing. Shall I?",
				"Grace answers that herself.",
			],
		},
		context,
	);
	const harness = await asServer(async (ctx) => {
		const made = { workspace: root, name: "Agent harnesses", input: {}, by };
		return (await makeThing(await ctx.get(Things, {}), HarnessProvider, made, ctx)).thing;
	});
	const device = await asServer(async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value);
	const captainOf = async (name: string, about: string, face: string, provider: unknown = helm) => {
		const input = { face, model: { ...model, provider }, location: { kind: "scratch", machine: device } } as never;
		// By who may use this device: the captain works on it.
		const made = { workspace: root, name, input, by: { kind: "person", person: machineOwner.person } as const };
		const { workspace: captain } = await asServer(async (ctx) =>
			makeWorkspace(await ctx.get(Things, {}), Captain, made, ctx),
		);
		const { CrewKind } = (await exportsOf(join(PLUGINS, "pi-roam-captains"), "contract.ts")) as {
			CrewKind: typeof GuestKind;
		};
		const chat = await chatOf(server, captain);
		await asServer(async (ctx) => {
			const { list } = await ctx.get(ThingsList, { workspace: captain, kind: CrewKind.name, from: "" });
			const [row] = (await until(list, ({ rows }) => rows.length > 0, ctx)).rows;
			const crew = await ctx.get(CrewKind.contract, { workspace: captain, thing: idOf(CrewKind, row!)! });
			// Cast: the kind is the real plugin's.
			await (crew as unknown as { setAbout(args: object, ctx: GuestsContext): Promise<null> }).setAbout(
				{ about },
				ctx,
			);
		});
		return { captain, chat };
	};
	const orders = await captainOf("Orders", "Keeps the order export and its mails running", "drawn:3");
	await captainOf("Website", "Looks after the shop's pages", "drawn:5", harness);
	await configure((it, ctx) => it.setWrites({ on: true }, ctx));
	await configure((it, ctx) => it.pick({ captain: orders.captain, on: true }, ctx));
	const tool = async (name: string, args: object) => {
		const response = await fetch(`http://127.0.0.1:${port}/mcp`, {
			method: "POST",
			headers: { authorization: `Bearer ${key}` },
			body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
		});
		return ((await response.json()) as { result: { content: { text: string }[] } }).result.content[0]!.text;
	};
	await page.open(`/at/w/${orders.captain}?app=${CodingApp}`);
	await settled(FIELD);
	await browser.type(FIELD, "How is the export doing?");
	await browser.click("[data-composer-send]");
	await answers(1);
	const [pass] = (await tool("pi_captains", {})).split(" ");
	await tool("pi_tell_captain", {
		captain: pass,
		text: "How does the nightly export do? And please keep the files for **a week**: some people read their mail late.",
	});
	await settled("[data-guest-letter-answer]");
	await answers(2);
	await both("4-captain");
	await pick();
	await browser.click('[data-suggestion="Grace"]');
	await browser.type(FIELD, " why a week?");
	const n = bot.calls.length;
	await browser.click("[data-composer-send]");
	await settled('[data-guest-here="working"]');
	await answers(3);
	await both("5-captain-dots");
	await use(passIn((await bot.call(n + 1)).context), "One in five opens the mail **after three days or more**.");
	await settled('[data-guest-here="answered"]');
	await both("6-captain-both");
	const menu = async (isWide: boolean) => {
		if (!isWide) await browser.size(PHONE);
		await browser.click("[data-guests-line] button");
		await settled("[data-guest-menu]");
		await shot("7-menu", isWide);
		await browser.escape();
		await wait(300);
	};
	await menu(true);
	await menu(false);
	await browser.size(DESKTOP);

	await configure((it, ctx) => it.runTest({}, ctx));
	const speak = (locale: string) => as(async (ctx) => (await ctx.get(LocaleChoice, {})).choose(locale, ctx));
	for (const [name, size, locale, locked] of [
		["8-settings", { ...DESKTOP, height: 2_500 }, "en", true],
		["9-settings-phone-es", { ...PHONE, height: 3_300 }, "es", true],
		["10-settings-lifted", { ...DESKTOP, height: 2_500 }, "en", false],
		["11-settings-lifted-phone-es", { ...PHONE, height: 3_300 }, "es", false],
	] as const) {
		await configure((it, ctx) => it.setLock({ on: locked }, ctx));
		await speak(locale);
		await browser.size(size);
		await page.open(`/at/w/${root}/t/${made.thing}/settings`);
		await settled("[data-guest-step]");
		await settled("[data-guest-captains]");
		await shot(name);
	}
	assert.deepEqual([...browser.errors, ...server.errors, ...server.pageErrors], []);
} finally {
	await page.close(context);
	await bot.close();
	await rm(base, { recursive: true, force: true });
}
process.exit(0);
