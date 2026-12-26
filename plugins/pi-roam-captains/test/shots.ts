// Pictures of the captains on a throwaway Pi with a scripted model: `npm run shots -- [folder]`. Needs CHROMIUM_BIN.
// The Machines sidebar and the Quiet look load with it when they stand beside this folder.
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { BACKGROUND_CONTEXT as context, until, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { type SessionDefaultsId, SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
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
import { Captain, type CaptainSummary } from "../contract.ts";

const HERE = resolve(import.meta.dirname, "..");
const folder = resolve(process.argv[2] ?? "/tmp/pi-roam-captains");
await mkdir(folder, { recursive: true });
const copies = await mkdtemp(join(tmpdir(), "captains-plugins-"));
const plugins: string[] = [];
for (const from of [HERE, resolve(HERE, "../pi-roam-machines-sidebar"), resolve(HERE, "../pi-roam-look")]) {
	if (!existsSync(from)) continue;
	const to = join(copies, basename(from));
	await cp(from, to, { recursive: true, filter: (path) => !/\/(node_modules|test|\.git)$/.test(path) });
	plugins.push(to);
}
const page = await openPage(
	{
		plugins: [TEST_MODEL_PROVIDER, ...plugins],
		as: owner,
		viewport: { ...DESKTOP, width: 1440 },
		colorScheme: "dark",
		allowWarnings: "pictures only",
		idleMs: 60_000,
	},
	context,
);
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
try {
	const { server, browser } = page;
	const shot = async (name: string) => {
		await wait(1_200);
		await browser.screenshot(join(folder, `${name}.png`));
	};
	const root = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const modelOf = async (name: string, script: string[]) => ({
		provider: await testModelProvider(server, { workspace: root, by: page.as, name, script }, context),
		model: ids.model("faux-1"),
		thinking: "off" as const,
	});
	const done = await modelOf("Quick", ["The form keeps its inputs on a 409. Tests pass, PR #8357 is a draft."]);
	const busy = await modelOf("Slow", [callAnswer("bash", { command: "sleep 600" })]);
	const start = (name: string, brief: string, crew: object) =>
		`await tools.edgardo__captains__crew__start(${JSON.stringify({ name, brief, model: crew })});`;
	await server.host.root(async (ctx) => {
		const thing = (await ctx.get(OneThing, { kind: SessionDefaultsKind.name })).thing.value as SessionDefaultsId;
		const defaults = await ctx.get(SessionDefaultsKind.contract, { workspace: root, thing });
		await withTicks(defaults, "edit")!.setFields({ model: done }, ctx);
	}, context);
	const lead = await modelOf("Lead", [
		callAnswer("codemode", {
			code: `await tools.edgardo__captains__crew__describe({ about: "Keeps the sign-up flow working" });
${start("Fix sign-up form", "Keep the inputs on a 409.", done)}
${start("Check the other forms", "Look for the same bug.", busy)}
return "started"`,
		}),
		"Two sessions are on it: one fixes the form, one checks the others.",
		"The sign-up form is fixed: inputs stay after a 409, tests pass, and PR #8357 is a draft for you to merge. The check of the other forms still runs.",
	]);
	const { workspace } = await server.host.root(async (ctx) => {
		const by = { kind: "person", person: page.as.person } as const;
		const input = { purpose: "Look after the sign-up flow of the web app.", model: lead, face: "drawn:0" };
		return makeWorkspace(await ctx.get(Things, {}), Captain, { workspace: root, name: "Web", input, by }, ctx);
	}, context);
	await wait(6_000);
	await page.open(`/at/w/${workspace}?app=${CodingApp}`);
	await wait(4_000);
	const other = async (name: string, face: string, purpose: string, script: string[]) => {
		const model = await modelOf(name, script);
		return server.host.root(async (ctx) => {
			const by = { kind: "person", person: page.as.person } as const;
			const input = { purpose, model, face };
			return makeWorkspace(await ctx.get(Things, {}), Captain, { workspace: root, name, input, by }, ctx);
		}, context);
	};
	const ask = `await tools.edgardo__captains__crew__describe({ about: "Database moves" });
return await tools.pi__things__workspace__ask({ question: "Merge the orders migration now?", choices: ["Merge it", "Hold it"] })`;
	const crewAsk = await modelOf("Asker", [
		callAnswer("codemode", {
			code: `return await tools.pi__things__workspace__ask({ question: "Drop the old index too?" })`,
		}),
		"Waiting for a word on the index.",
	]);
	const data = await other("Data", "drawn:6", "Look after the database.", [
		callAnswer("codemode", { code: `${start("Old index", "Look at the old index.", crewAsk)}\n${ask}` }),
		"The orders migration is ready. Shall I merge it?\n\n- It adds `region`, empty for old rows.\n- It ran on a copy in 40 seconds.",
		"Merging it now.",
		"Noted.",
	]);
	const line = `return await tools.edgardo__captains__crew__describe({ about: "Docs follow every release" })`;
	await other("Docs", "drawn:4", "Keep the docs current.", [callAnswer("codemode", { code: line }), "Ready."]);
	// A session in no captain, which the Machines sidebar goes on showing.
	await server.host.root(async (ctx) => {
		const by = { kind: "person", person: page.as.person } as const;
		const place = { workspace: root, name: "Weekly notes", input: { model: done }, by };
		await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, place, ctx);
	}, context);
	await server.host.root(async (ctx) => {
		const by = { kind: "person", person: page.as.person } as const;
		const old = { workspace, name: "Rename the route", input: { model: done }, by };
		const made = await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, old, ctx);
		await wait(3_000);
		const place = withTicks(await ctx.get(Workspace, { workspace }), "move")!;
		await place.archiveWorkspace({ workspace: made.workspace, archived: true }, ctx);
	}, context);
	await wait(4_000);
	await shot("captain-dark");
	await browser.click("[data-captain-done]");
	await shot("done-dark");
	await browser.click("[data-captain-archived] button");
	await wait(2_500);
	await shot("restored-dark");
	console.log(await browser.evaluate("location.pathname"), workspace);
	await browser.evaluate(`document.querySelector('[data-coding-row="${workspace}"]').click()`);
	await wait(2_000);
	await browser.colorScheme("light");
	await shot("captain-light");
	await browser.click("[data-captain-limit]");
	await shot("limit-light");
	await browser.colorScheme("dark");
	await shot("limit-dark");
	await browser.click('[data-captain-limit-item="6"]');
	await shot("limit-changed-dark");
	await browser.click("[data-captain-face]");
	await shot("face-dark");
	for (const set of ["profiles", "doodles", "bauhaus"]) {
		await browser.click(`[data-captain-face-set="${set}"]`);
		await shot(`face-${set}-dark`);
	}
	// A picture as a person's upload gives it: a tall one, cut to its middle.
	await browser.evaluate(`(async () => {
		const canvas = Object.assign(document.createElement("canvas"), { width: 300, height: 500 });
		const draw = canvas.getContext("2d");
		draw.fillStyle = "teal"; draw.fillRect(0, 0, 300, 500);
		draw.fillStyle = "gold"; draw.beginPath(); draw.arc(150, 250, 110, 0, 7); draw.fill();
		const blob = await new Promise((done) => canvas.toBlob(done));
		const files = new DataTransfer(); files.items.add(new File([blob], "me.png", { type: "image/png" }));
		const input = document.querySelector("[data-captain-upload]");
		input.files = files.files; input.dispatchEvent(new Event("change", { bubbles: true }));
	})()`);
	await shot("uploaded-dark");
	// A real drag of a file from outside the page, over the faces, then dropped beside them: the page stays.
	const dragged = join(folder, "uploaded-dark.png");
	const address = await browser.evaluate("location.href");
	const [x, y] = (await browser.evaluate(`(() => {
		const box = document.querySelector("[data-captain-faces]").getBoundingClientRect();
		return [box.x + box.width / 2, box.y + box.height / 2];
	})()`)) as [number, number];
	const dragTo = (type: string, at: { x: number; y: number }) =>
		browser.call("Input.dispatchDragEvent", {
			type,
			...at,
			data: { items: [], files: [dragged], dragOperationsMask: 1 },
		});
	await dragTo("dragEnter", { x, y });
	await dragTo("dragOver", { x, y });
	await browser.wait(`document.querySelector('[data-captain-drop="over"]') !== null`);
	await shot("dragging-dark");
	await browser.colorScheme("light");
	await shot("dragging-light");
	await dragTo("dragOver", { x: 5, y: 5 });
	await browser.wait(`document.querySelector('[data-captain-drop="near"]') !== null`);
	await dragTo("drop", { x: 5, y: 5 });
	await wait(500);
	if ((await browser.evaluate("location.href")) !== address) throw new Error("the page left for a dropped file");
	const faceNow = `document.querySelector('[data-captain-faces] [aria-checked="true"] img').src`;
	const before = await browser.evaluate(faceNow);
	await dragTo("dragEnter", { x, y });
	await dragTo("dragOver", { x, y });
	await dragTo("drop", { x, y });
	await browser.wait(`${faceNow} !== ${JSON.stringify(before)}`);
	await browser.wait(`document.querySelector("[data-captain-drop]") === null`);
	await shot("dropped-light");
	await browser.colorScheme("dark");
	await browser.escape();
	await wait(500);
	// The settings from the row's real menu: over the same page, and gone with Escape and with Back.
	const settings = "[data-captain-settings]";
	const openSettings = async () => {
		await browser.evaluate(
			`document.querySelector('[data-captain="${workspace}"] [data-coding-row="${workspace}"]').dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 120, clientY: 160 }))`,
		);
		await browser.wait(`document.querySelector('[data-coding-action="edgardo.captains.settings"]') !== null`);
		await shot("menu-dark");
		await browser.click('[data-coding-action="edgardo.captains.settings"]');
		await browser.wait(`document.querySelector("${settings}") !== null`);
		await browser.wait(`document.querySelector("[data-coding-context-menu][data-open]") === null`);
	};
	const inside = `document.querySelector("[data-sheet-frame]").contains(document.activeElement)`;
	await openSettings();
	await shot("settings-dark");
	if ((await browser.evaluate(inside)) !== true) throw new Error("the settings window has no focus");
	await browser.colorScheme("light");
	await browser.evaluate(`document.querySelector('[data-captain-settings-part="chat"]').scrollIntoView()`);
	await shot("settings-light");
	await browser.colorScheme("dark");
	await browser.escape();
	await browser.wait(`document.querySelector("${settings}") === null`);
	await openSettings();
	await browser.back();
	await browser.wait(`document.querySelector("${settings}") === null`);
	await page.open(`/at/w/${data.workspace}`);
	await wait(3_000);
	await shot("needs-dark");
	await browser.click("[data-captain-needs]");
	await shot("needs-open-dark");
	await browser.evaluate(`(() => {
		const sheet = document.querySelector("[role=dialog]");
		[...sheet.querySelectorAll("button,label,[role=radio]")].find((e) => e.textContent.trim() === "Merge it").click();
	})()`);
	await shot("needs-picked-dark");
	const submit = `[...document.querySelectorAll("[role=dialog] button")].find((e) => e.textContent.trim() === "Submit").click()`;
	await browser.evaluate(submit);
	await wait(2_000);
	await shot("needs-one-dark");
	await browser.type("[role=dialog] textarea", "Yes, drop it.");
	await browser.evaluate(submit);
	await wait(3_000);
	await shot("needs-after-dark");
	await browser.click("[data-captain-new]");
	await browser.wait(`document.querySelector("[data-captain-access]") !== null`);
	await shot("new-dark");
	await browser.evaluate(`document.querySelector("[data-captain-access]").scrollIntoView()`);
	await shot("new-access-dark");
	await browser.click("[data-captain-location] button");
	await shot("new-machine-dark");
	await browser.escape();
	await wait(500);
	await browser.evaluate(
		`[...document.querySelectorAll("button")].find((e) => e.textContent.trim() === "Make").click()`,
	);
	await wait(4_000);
	await shot("made-dark");
	// Editor on the whole Pi, as the form had it: given by this page once the captain had its chat.
	await browser.evaluate(
		`document.querySelector('[data-coding-row="' + location.pathname.split("/").at(-1) + '"]')
			.closest("[data-captain]").querySelector("[data-coding-more]").click()`,
	);
	await browser.wait(`document.querySelector('[data-coding-action="edgardo.captains.settings"]') !== null`);
	await browser.click('[data-coding-action="edgardo.captains.settings"]');
	await browser.wait(
		`document.querySelector('[data-captain-settings-part="access"]')?.textContent.includes("The whole Pi")`,
	);
	await browser.evaluate(`document.querySelector('[data-captain-settings-part="access"]').scrollIntoView()`);
	await shot("access-dark");
	await browser.escape();
	await browser.wait(`document.querySelector("${settings}") === null`);
	// A session asked for: the captain offers it, one press makes it in the project, and its report comes back.
	const projectFolder = join(await realpath(await mkdtemp(join(tmpdir(), "captains-shop-"))), "webshop");
	await mkdir(projectFolder);
	const webshop = await server.host.root(async (ctx) => {
		const by = { kind: "person", person: page.as.person } as const;
		const input = { folder: ids.folder(projectFolder), model: done };
		return makeWorkspace(await ctx.get(Things, {}), Project, { workspace: root, name: "webshop", input, by }, ctx);
	}, context);
	const wanted = {
		name: "Fix the login",
		brief: "The login page loops after a wrong password. Find out why and fix it.",
	};
	const helm = await other("Helm", "winkfold:doodles/sunglasses", "Offer the session I ask for.", [
		callAnswer("codemode", {
			code: `return await tools.edgardo__captains__crew__offer(${JSON.stringify({ ...wanted, project: "webshop", folder: projectFolder })})`,
		}),
		"Pick where it goes.",
		"It runs in webshop. I'll tell you when it is done.",
		"The login is fixed: it keeps its inputs now.",
	]);
	await wait(3_000);
	await page.open(`/at/w/${helm.workspace}?app=${CodingApp}`);
	await browser.wait(
		`document.querySelector('[data-captain-offer-start="project"]:not([disabled], [aria-disabled="true"])') !== null`,
	);
	await shot("offer-dark");
	await browser.colorScheme("light");
	await browser.size(PHONE);
	await shot("offer-phone");
	await browser.size({ ...DESKTOP, width: 1440 });
	await browser.colorScheme("dark");
	await wait(1_000);
	await browser.click('[data-captain-offer-start="project"]');
	await browser.wait(`document.body.textContent.includes("This project session's report")`);
	await browser.wait(`document.querySelector("[data-captain-needs]") === null`);
	await wait(2_000);
	await shot("offered-dark");
	const inShop = await server.host.root(async (ctx) => {
		const { rows } = await until(
			(await ctx.get(Workspace, { workspace: webshop.workspace })).children,
			() => true,
			ctx,
		);
		return rows.map(({ name }) => name);
	}, context);
	if (inShop.join() !== wanted.name) throw new Error(`the project has: ${inShop.join()}`);
	if ((await browser.evaluate(`document.querySelector("[data-captain-offer-start]") === null`)) !== true)
		throw new Error("the offer still stands after it was taken");
	// Its chat archived, then deleted.
	const chat = await server.host.root(async (ctx) => {
		const [facts] = await (await ctx.get(Things, {})).factsOf({ rows: [data.workspace] }, ctx);
		return (facts?.summary as CaptainSummary).session!;
	}, context);
	const inPlace = (gone: boolean) =>
		server.host.root(async (ctx) => {
			const place = withTicks(await ctx.get(Workspace, { workspace: data.workspace }), "move")!;
			if (gone) await place.removeWorkspace({ workspace: chat }, ctx);
			else await place.archiveWorkspace({ workspace: chat, archived: true }, ctx);
		}, context);
	await inPlace(false);
	await page.open(`/at/w/${data.workspace}?app=${CodingApp}`);
	await wait(2_000);
	await shot("archived-chat-dark");
	await inPlace(true);
	await shot("gone-chat-dark");
	await browser.click("[data-captain-away] button");
	await wait(3_000);
	await shot("new-chat-dark");
	// A goal: proposed, approved, at work with its history, and a group of reports.
	const goal = {
		title: "Get the sign-up page under 300 ms",
		metric: { unit: "ms", baseline: 900, target: 300 },
		parts: 6,
		proof: "npm run bench, the median of three runs; a verifier repeats it on the commit",
		crew: 8,
		budget: 25,
	};
	const call = (verb: string, args: object) =>
		`await tools.edgardo__captains__crew__${verb}(${JSON.stringify(args)});`;
	const parts = ["Images", "Fonts", "Queries"].map((name) => start(name, `Speed up: ${name}`, done)).join("\n");
	const speed = await other("Speed", "drawn:2", "Make sign-up fast.", [
		callAnswer("codemode", { code: `${call("describe", { about: "Fast pages" })}\n${call("propose", goal)}` }),
		"I measured 900 ms. The goal is ready for you to approve.",
		callAnswer("codemode", {
			code: `${call("progress", { goal: 1, value: 640, done: 2, note: "Smaller images and one query less", evidence: "bench on 3f2c1ab: 640 ms, verifier says PASS" })}
${call("progress", { goal: 1, value: 480, done: 3, note: "Fonts load late", evidence: "bench on 91be04d: 480 ms" })}
${parts}`,
		}),
		"The first wave is out.",
		"Three parts came back, all with passing tests.",
	]);
	await wait(3_000);
	await page.open(`/at/w/${speed.workspace}?app=${CodingApp}`);
	await wait(3_000);
	await shot("goal-pill-dark");
	await browser.click("[data-captain-proposal]");
	await shot("goal-proposed-dark");
	// The scripted model costs nothing: the form must have read that from the real server, and said so.
	const notice = await browser.evaluate(`document.querySelector("[data-budget-notice]")?.textContent ?? ""`);
	if (!String(notice).includes("has no price in Pi")) throw new Error(`the budget's notice says: ${notice}`);
	await browser.colorScheme("light");
	await browser.size(PHONE);
	await wait(1_000);
	await shot("goal-proposed-phone");
	await browser.evaluate(`document.querySelector("[data-goal-approve]").scrollIntoView()`);
	await shot("goal-approve-phone");
	await browser.click("[data-goal-approve]");
	await wait(9_000);
	await shot("goal-running-phone");
	await browser.size({ ...DESKTOP, width: 1440 });
	await browser.colorScheme("dark");
	await shot("goal-running-dark");
	await browser.click("[data-goal-change]");
	await shot("goal-change-dark");
	await browser.escape();
	await wait(500);
	await shot("goal-chat-dark");
	const budget = await browser.evaluate(`document.querySelector("[data-captain-budget]")?.textContent ?? ""`);
	if (!String(budget).includes("has no price in Pi")) throw new Error(`the budget on the screen says: ${budget}`);
	await browser.size(PHONE);
	await wait(1_000);
	await shot("goal-chat-phone");
	await page.open(`/at/w/${workspace}`);
	await wait(2_000);
	await shot("captain-phone");
	// On a phone the menu is a sheet: the window takes its place.
	await browser.evaluate(`document.querySelector('[data-coding-rail-open], [aria-label*="idebar"]')?.click()`);
	await wait(1_000);
	await shot("rail-phone");
	await browser.evaluate(`document.querySelector('[data-captain="${workspace}"] [data-coding-more]').click()`);
	await browser.wait(`document.querySelector('[data-coding-action="edgardo.captains.settings"]') !== null`);
	await wait(800);
	await shot("menu-phone");
	await browser.click('[data-coding-action="edgardo.captains.settings"]');
	await browser.wait(`document.querySelector("${settings}") !== null`);
	await shot("settings-phone");
	const inAccess = `document.querySelector('[data-captain-settings-part="access"]')`;
	await browser.wait(`${inAccess}?.querySelector("button") != null`);
	await browser.evaluate(`${inAccess}.querySelector("button").click()`);
	await browser.wait(`document.querySelector("[data-captain-access]") !== null`);
	await browser.evaluate(`${inAccess}.scrollIntoView()`);
	await shot("access-phone");
	if ((await browser.evaluate(`document.querySelector("${settings}") !== null`)) !== true)
		throw new Error("the settings window went with the menu's sheet");
} finally {
	await page.close(context);
}
