// Pictures of the captains on a throwaway Pi with a scripted model: `npm run shots -- [folder]`. Needs CHROMIUM_BIN.
// The Machines sidebar and the Quiet look load with it when they stand beside this folder.
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { BACKGROUND_CONTEXT as context, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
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
	await browser.escape();
	await wait(500);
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
	await shot("new-dark");
	await browser.click("[data-captain-location] button");
	await shot("new-machine-dark");
	await browser.escape();
	await wait(500);
	await browser.evaluate(
		`[...document.querySelectorAll("button")].find((e) => e.textContent.trim() === "Make").click()`,
	);
	await wait(4_000);
	await shot("made-dark");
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
	await page.open(`/at/w/${workspace}`);
	await browser.size(PHONE);
	await wait(2_000);
	await shot("captain-phone");
} finally {
	await page.close(context);
}
