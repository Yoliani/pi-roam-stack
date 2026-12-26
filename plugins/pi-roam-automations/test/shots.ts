// Pictures of the plugin on a throwaway Pi with scripted models: `npm run shots -- [folder]`. Needs CHROMIUM_BIN, or a
// Chrome it finds. Captains and the Machines sidebar load with it when they stand beside this folder; another plugin in
// ALONGSIDE (a folder, such as badlogic's pi-roam-automation) does too, to see both together.
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { BACKGROUND_CONTEXT as context, sessionOf, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { type SessionDefaultsId, SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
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
import { type AutomationId, type Draft, Mine } from "../own.ts";

// No picture says who or where its maker is.
process.env.TZ = "Europe/Madrid";

const HERE = resolve(import.meta.dirname, "..");
const folder = resolve(process.argv[2] ?? "/tmp/pi-roam-automations");
await mkdir(folder, { recursive: true });
const copies = await mkdtemp(join(tmpdir(), "automations-plugins-"));
const plugins: string[] = [];
const beside = ["../pi-roam-captains", "../pi-roam-machines-sidebar"].map((path) => resolve(HERE, path));
for (const from of [HERE, ...beside, ...(process.env.ALONGSIDE ? [resolve(process.env.ALONGSIDE)] : [])]) {
	if (!existsSync(from)) continue;
	const to = join(copies, basename(from));
	const real = await realpath(from);
	await cp(real, to, { recursive: true, filter: (path) => !/\/(node_modules|test|docs|\.git)$/.test(path) });
	plugins.push(to);
}
const page = await openPage(
	{
		plugins: [TEST_MODEL_PROVIDER, ...plugins],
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
// Whatever hangs, this ends.
setTimeout(() => {
	console.error("shots: not done within 3 minutes");
	process.exit(1);
}, 180_000).unref();
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
try {
	const { server, browser } = page;
	// A view that failed never comes to what is waited for: said at once, with the page's own words.
	const there = async (what: string) => {
		const end = Date.now() + 20_000;
		while (Date.now() < end) {
			if ((await browser.evaluate(`Boolean(${what})`)) === true) return;
			await wait(150);
		}
		const words = await browser.evaluate("document.body.innerText.slice(0, 400)");
		throw new Error(`not within 20 s: ${what}\nThe page: ${words}\n${browser.errors.join("\n").slice(0, 2_000)}`);
	};
	const by = { kind: "person", person: page.as.person } as const;
	const shot = async (name: string) => {
		await wait(900);
		await browser.screenshot(join(folder, `${name}.png`));
	};
	const root = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const modelOf = async (name: string, script: string[]) => ({
		provider: await testModelProvider(server, { workspace: root, by: page.as, name, script }, context),
		model: ids.model("faux-1"),
		thinking: "off" as const,
	});
	const usual = await modelOf("Usual", ["Ready."]);
	await server.host.root(async (ctx) => {
		const thing = (await ctx.get(OneThing, { kind: SessionDefaultsKind.name })).thing.value as SessionDefaultsId;
		const defaults = await ctx.get(SessionDefaultsKind.contract, { workspace: root, thing });
		await withTicks(defaults, "edit")!.setFields({ model: usual }, ctx);
	}, context);
	const work = await realpath(await mkdtemp("/tmp/shop-"));
	const project = async (name: string) => {
		const at = join(work, name);
		await mkdir(at);
		return server.host.root(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						Project,
						{ workspace: root, name, input: { folder: ids.folder(at) }, by },
						ctx,
					)
				).workspace,
			context,
		);
	};
	const webshop = await project("webshop");
	const docs = await project("docs");
	const session = async (workspace: WorkspaceId, name: string, model: typeof usual) =>
		server.host.root(
			async (ctx) =>
				sessionOf(
					(
						await makeWorkspace(
							await ctx.get(Things, {}),
							SessionWorkspace,
							{ workspace, name, input: { model }, by },
							ctx,
						)
					).workspace,
				),
			context,
		);
	const link = await server.client(page.as, context);
	const mine = <T>(act: (held: Held, ctx: Ctx) => Promise<T>) =>
		link.root(async (ctx) => act(await ctx.get(Mine, {}), ctx), context);
	type Ctx = Parameters<Parameters<typeof link.root>[0]>[0];
	type Held = Awaited<ReturnType<typeof heldOf>>;
	const heldOf = (ctx: Ctx) => ctx.get(Mine, {});
	const make = (draft: Omit<Draft, "archive">) =>
		mine(async (held, ctx) => (await held.make({ draft: { ...draft, archive: true } }, ctx)).automation);
	const run = async (automation: AutomationId, until: (state: string) => boolean) => {
		await mine((held, ctx) => held.runNow({ automation }, ctx));
		for (let turn = 0; turn < 200; turn++) {
			const { runs } = await mine((held, ctx) => held.runs({ automation }, ctx));
			if (until(runs[0]!.state)) return;
			await wait(200);
		}
		throw new Error(`the run of ${automation} doesn't come to that`);
	};
	const ended = (state: string) => ["done", "failed", "stopped"].includes(state);
	const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
	const fresh = (place: WorkspaceId, model: typeof usual | null = null) =>
		({ kind: "new", place, location: null, model }) as const;

	// The page before anything is there.
	const pageThing = await server.host.root(
		async (ctx) => (await ctx.get(OneThing, { kind: AutomationsPage.name })).thing.value,
		context,
	);
	const address = (...piece: string[]) =>
		`/at/w/${root}/t/${pageThing}${piece.length === 0 ? "" : `/-/${piece.join("/")}`}?app=${CodingApp}`;
	await page.open(address());
	await there(`document.querySelector("[data-automation-new]") !== null`);
	await shot("empty");

	const reads = await modelOf("Reads", [
		"Three pull requests are open.\n\n- **Checkout: keep the cart** waits for your review since Tuesday.\n- Two others have failing tests; I left a comment on each.",
	]);
	const reviews = await make({
		name: "Open pull requests",
		task: "Look at the open pull requests of this repository. Tell me which wait for me, the oldest first, and what blocks the others. Change nothing.",
		when: { kind: "clock", time: "09:00", days: ["mon", "tue", "wed", "thu", "fri"], zone },
		target: fresh(webshop, reads),
	});
	await run(reviews, ended);
	await run(reviews, ended);
	const asks = await modelOf("Asks", [
		callAnswer("codemode", {
			code: `return await tools.pi__things__workspace__ask({ question: "The release notes are ready. Publish them?", choices: ["Publish", "Not yet"] })`,
		}),
		"The release notes are ready. I asked whether to publish them.",
	]);
	const notes = await make({
		name: "Release notes",
		task: "Write the release notes of the week.",
		when: { kind: "clock", time: "16:30", days: ["fri"], zone: "America/New_York" },
		target: fresh(docs, asks),
	});
	await run(notes, (state) => state === "waiting");
	const nightly = await make({
		name: "Nightly checks",
		task: "Run the slow tests and look into what fails.",
		when: { kind: "every", minutes: 360 },
		target: { kind: "session", session: await session(webshop, "Test desk", usual) },
	});
	await run(nightly, ended);
	const old = await session(docs, "Old desk", usual);
	const broken = await make({
		name: "Broken links",
		task: "Look for broken links in the docs.",
		when: { kind: "every", minutes: 1440 },
		target: { kind: "session", session: old },
	});
	await server.host.root(async (ctx) => {
		const { Workspace } = await import("@earendil-works/pi-roam/v1");
		const place = withTicks(await ctx.get(Workspace, { workspace: docs }), "move")!;
		await place.archiveWorkspace({ workspace: old as unknown as WorkspaceId, archived: true }, ctx);
	}, context);
	await run(broken, ended);
	const slow = await modelOf("Slow", [callAnswer("bash", { command: "sleep 600" }), "Done."]);
	const deps = await make({
		name: "Dependency updates",
		task: "Update what is safe to update, one pull request each.",
		when: { kind: "clock", time: "07:00", days: ["mon"], zone },
		target: fresh(webshop, slow),
	});
	await run(deps, (state) => state === "working");

	// An agent that asks for one.
	const proposal = {
		name: "Weekly numbers",
		task: "Read last week's orders and tell me what changed: orders, returns, and the three products that moved most.",
		when: { kind: "clock", time: "08:00", days: ["mon"], zone },
		place: webshop,
		why: "You asked for the numbers every Monday.",
	};
	const planner = await modelOf("Planner", [
		callAnswer("codemode", {
			code: `return await tools.edgardo__automations__tools__propose(${JSON.stringify(proposal)})`,
		}),
		"I proposed it: approve it, and it runs every Monday at eight.",
		"It is set.",
	]);
	const chat = await session(webshop, "Shop numbers", planner);
	await server.host.root(async (ctx) => {
		const { SessionControl } = await import("@earendil-works/pi-roam/v1/sessions");
		const author = { ...by, name: "Ana" };
		const said = { text: "Give me the shop's numbers every Monday at eight.", author, requestId: "ask" };
		await (await ctx.get(SessionControl, { session: chat })).send(said, ctx);
	}, context);

	await page.open(address());
	await there(`document.querySelectorAll("[data-automation]").length === 5`);
	await shot("list");
	await browser.colorScheme("dark");
	await shot("list-dark");
	await browser.colorScheme("light");
	await browser.click(`[data-automation="${reviews}"]`);
	await there(`document.querySelector("[data-automation-run]") !== null`);
	await shot("one");
	await page.open(address(broken));
	await there(`document.querySelector("[data-automation-run]") !== null`);
	await shot("failed");
	await page.open(address(notes));
	await there(`document.querySelector("[data-automation-run]") !== null`);
	await shot("waiting");
	await page.open(address(reviews, "edit"));
	await there(`document.querySelector("[data-automation-preview]") !== null`);
	await shot("form");
	await page.open(address("new"));
	await there(`document.querySelector("[data-automation-preview]") !== null`);
	await browser.evaluate(`document.querySelector("[data-automation-save]").scrollIntoView({ block: "end" })`);
	await shot("form-switch");
	await browser.click('[data-automation-way="session"]');
	await browser.click('[data-automation-way="once"]');
	await shot("form-session");
	await page.open(`/at/w/${chat}?app=${CodingApp}`);
	await there(`document.querySelector("[data-automation-approve]:not([disabled])") !== null`);
	await shot("proposal");
	await browser.click("[data-automation-approve]");
	await there(`document.querySelector("[data-automation-approve]") === null`);
	await there(`document.querySelectorAll("[data-automation-line]").length >= 4`);
	await shot("approved");

	await browser.size(PHONE);
	await page.open(address());
	await there(`document.querySelectorAll("[data-automation]").length === 6`);
	await shot("list-phone");
	await browser.evaluate(`document.querySelector('[data-coding-rail-open], [aria-label*="idebar"]')?.click()`);
	await there(`document.querySelector("[data-automations]")?.checkVisibility() === true`);
	await shot("rail-phone");
	await page.open(address(reviews));
	await there(`document.querySelector("[data-automation-run]") !== null`);
	await shot("one-phone");
	await page.open(address(reviews, "edit"));
	await there(`document.querySelector("[data-automation-preview]") !== null`);
	await shot("form-phone");
	await browser.evaluate(`document.querySelector("[data-automation-save]").scrollIntoView({ block: "end" })`);
	await shot("form-end-phone");
} finally {
	await page.close(context);
}
