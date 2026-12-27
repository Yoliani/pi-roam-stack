// Pictures of the sidebar on a throwaway Pi with two more machines of the test's own: `npm run shots -- [folder]`.
// Needs CHROMIUM_BIN, or a Chrome it finds. Captains and Tidy load with it where they stand beside this folder; another
// plugin in ALONGSIDE (a folder, such as Quiet look's) does too.
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { BACKGROUND_CONTEXT as context, epochOf, idOf, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { Machine, type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeThing, makeWorkspace, OneThing, setRowFacts, Things } from "@earendil-works/pi-roam/v1/server";
import { ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, openPage, owner, PHONE, TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";
import type { RemoteAnswer } from "../remote.ts";
import { OtherMachine } from "./other-machine/contract.ts";

// No picture says who or where its maker is.
process.env.TZ = "Europe/Madrid";
const HERE = resolve(import.meta.dirname, "..");
const folder = resolve(process.argv[2] ?? "/tmp/pi-roam-machines-sidebar");
await mkdir(folder, { recursive: true });
const copies = await mkdtemp(join(tmpdir(), "machines-plugins-"));
const work = await realpath(await mkdtemp(join(tmpdir(), "machines-work-")));
const plugins: string[] = [];
const beside = ["captains", "tidy"].map((name) => resolve(HERE, `../pi-roam-${name}`));
const more = process.env.ALONGSIDE ? [resolve(process.env.ALONGSIDE)] : [];
for (const from of [HERE, ...beside, ...more, join(HERE, "test/other-machine")]) {
	if (!existsSync(from)) continue;
	const to = join(copies, basename(from));
	await cp(await realpath(from), to, {
		recursive: true,
		filter: (path) => !/\/(node_modules|docs|\.git)$/.test(path) && path !== join(HERE, "test"),
	});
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
		as: (server, ctx) => owner(server, ctx),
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
		await browser.screenshot(join(folder, `${name}.png`));
	};
	const by = { kind: "person", person: page.as.person } as const;
	const HOUR = 3_600_000;
	const root = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const here = await server.host.root(
		async (ctx) => (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId,
		context,
	);
	const machine = (name: string, answer: RemoteAnswer) =>
		server.host.root(async (ctx) => {
			const input = { pi: JSON.stringify(answer) };
			const things = await ctx.get(Things, {});
			const { thing } = await makeThing(things, OtherMachine, { workspace: root, name, input, by }, ctx);
			return idOf(Machine, { thing, kind: OtherMachine.name, implements: Machine.name })!;
		}, context);
	const project = async (name: string, repo?: string) => {
		const at = join(work, name);
		await mkdir(join(at, ".git"), { recursive: true });
		if (repo !== undefined) await writeFile(join(at, ".git/config"), `[remote "origin"]\n\turl = ${repo}\n`);
		return server.host.root(async (ctx) => {
			const made = { workspace: root, name, input: { folder: ids.folder(at) }, by };
			return (await makeWorkspace(await ctx.get(Things, {}), Project, made, ctx)).workspace;
		}, context);
	};
	const session = (workspace: WorkspaceId, name: string, hours: number, state = "", on: MachineId = here) =>
		server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const real = Date.now;
			const touchedAt = epochOf(real() - hours * HOUR);
			Date.now = () => touchedAt;
			const input = { model: null, location: { kind: "scratch", machine: on } } as const;
			const row = await makeWorkspace(things, SessionWorkspace, { workspace, name, input, by }, ctx)
				.then(({ workspace: at }) => at)
				.finally(() => {
					Date.now = real;
				});
			if (state !== "") {
				const run = state === "failed" ? "failed" : "idle";
				const answeredAt = state === "unread" ? touchedAt : epochOf(0);
				const summary = { run, busy: 0, answeredAt, main: ROOT_MAIN } as const;
				const attention = state === "failed" ? "failed" : "none";
				await setRowFacts(things, SessionWorkspace, { row, touchedAt, attention, summary }, ctx);
			}
			return sessionOf(row);
		}, context);
	const far = (id: string, name: string, hours: number, parent?: string, status?: "working" | "failed") => ({
		id,
		name,
		touchedAt: String(Date.now() - hours * HOUR),
		...(parent === undefined ? {} : { parent }),
		...(status === undefined ? {} : { status }),
	});
	const vps = await machine("ovh-vps", {
		sessions: [
			far("v1", "Deploy the new checkout", 0.1, "vp", "working"),
			far("v2", "Nightly backups fail", 5, "vp"),
			far("v3", "Certificates run out in May", 3),
			far("v4", "Clean the old logs", 30),
		],
		projects: [
			{ id: "vp", name: "webshop", folder: "/srv/webshop", repo: "h.io/ana/webshop" },
			{ id: "vq", name: "status-page", folder: "/srv/status", repo: "h.io/ana/status" },
		],
		server: "pi-vps",
		root: "root-vps",
	});
	await machine("studio", {
		sessions: [far("s1", "Pictures for the spring sale", 7, "sp"), far("s2", "Try the new font", 26)],
		projects: [{ id: "sp", name: "webshop", folder: "/Users/ana/webshop", repo: "h.io/ana/webshop" }],
		server: "pi-studio",
		root: "root-studio",
	});
	await machine("old-laptop", { sessions: [], projects: [], why: "Connection timed out." });
	const shop = await project("webshop", "git@h.io:ana/webshop.git");
	const docs = await project("docs");
	await session(shop, "Keep the cart after sign-in", 1, "unread");
	await session(shop, "Prices with two currencies", 28);
	for (const [index, name] of ["Search: typos", "Refund button", "Order mails", "Slow pages", "Test data"].entries())
		await session(shop, name, 50 + index * 24);
	await session(docs, "Rewrite the setup guide", 9);
	await session(root, "What is new in the last release", 0.3);
	await session(root, "Why is the build slow", 2, "failed");
	await session(root, "Disk space", 4, "", vps);
	for (const [index, name] of ["Names for the app", "Compare two hosts", "A letter", "Trip in June"].entries())
		await session(root, name, 40 + index * 20);

	const home = `/at/w/${root}?app=${CodingApp}`;
	await page.open(home);
	await shows('[data-remote-session="v1"]');
	await shows("[data-machine-away]");
	await there(`document.querySelectorAll('[data-sidebar-section="projects"] [data-remote-project]').length === 1`);
	await shot("sidebar");
	await browser.colorScheme("light");
	await shot("sidebar-light");
	await page.open(`${home}&modal=edgardo.machines.project/${shop}`);
	await shows("[data-project-member]");
	await shot("project");
	await browser.colorScheme("dark");
	await browser.size({ ...PHONE, width: 402, height: 874 });
	await shot("project-phone");
	await page.open(home);
	await browser.click("[data-coding-rail-open]");
	await there(`document.querySelector('[data-sidebar-section="projects"]')?.checkVisibility() === true`);
	await shot("sidebar-phone");
	await page.open(`${home}&modal=pi.chrome.me/preferences`);
	await shows("[data-machines-preference]");
	await browser.evaluate(`document.querySelector("[data-machines-preference]").scrollIntoView({ block: "center" })`);
	await shot("preferences-phone");
} finally {
	await page.close(context);
	await rm(copies, { recursive: true, force: true });
	await rm(work, { recursive: true, force: true });
}
