// Pictures of the sidebar on a throwaway Pi with two more machines of the test's own: `npm run shots -- [folder]`.
// Needs CHROMIUM_BIN, or a Chrome it finds. Captains and Tidy load with it where they stand beside this folder; another
// plugin in ALONGSIDE (a folder, such as Quiet look's) does too, with its strength at STRENGTH. SPANISH=1 takes them in
// Spanish, LOOKS=1 those of projects with icons and colours, INSIDE=1 those of projects inside projects, SNOOZE=1 those of snoozed sessions,
// FOLDS=1 those of Projects and Chats folded, ROWS=1 those of every state a row has (with a real agent at work, and a
// pull request from a stand-in `gh` where Pull requests stands beside this folder), LONG=1 those of rows with the least
// room (long machine names, out of reach, three levels in), MANY=1 measures about 300 sessions on four machines instead.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { chmod, cp, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, delimiter, join, resolve } from "node:path";
import {
	BACKGROUND_CONTEXT as context,
	epochOf,
	idOf,
	MyMarks,
	Person,
	sessionOf,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { Machine, type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { makeThing, makeWorkspace, OneThing, setRowFacts, Things } from "@earendil-works/pi-roam/v1/server";
import { ROOT_MAIN, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	agentAsks,
	callAnswer,
	DESKTOP,
	ids,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { TINTS } from "../looks.ts";
import type { RemoteAnswer } from "../remote.ts";
import { choicesAt, Snoozed, SnoozeTerms, type Terms } from "../snooze.ts";
import { OtherMachine, Question } from "./other-machine/contract.ts";

// No picture says who or where its maker is.
process.env.TZ = "Europe/Madrid";
const HERE = resolve(import.meta.dirname, "..");
const folder = resolve(process.argv[2] ?? "/tmp/pi-roam-machines-sidebar");
await mkdir(folder, { recursive: true });
const copies = await mkdtemp(join(tmpdir(), "machines-plugins-"));
const work = await realpath(await mkdtemp(join(tmpdir(), "machines-work-")));
const plugins: string[] = [];
const beside = ["captains", "tidy", ...(process.env.ROWS || process.env.LONG ? ["pull-requests"] : [])].map((name) =>
	resolve(HERE, `../pi-roam-${name}`),
);
/** A `gh` that knows one open pull request of the branch `faster-cart`, and reads no account. */
const GH = `
let input = "";
process.stdin.on("data", (text) => { input += text; }).on("end", () => {
	const pull = { number: Number(process.env.LONG ? 48215 : 12), title: "Faster checkout", url: "https://github.com/acme/shop/pull/12", state: "OPEN",
		isDraft: false, mergeable: "MERGEABLE", reviewDecision: "REVIEW_REQUIRED", additions: 4, deletions: 1,
		changedFiles: 1, headRefName: "faster-cart", baseRefName: "main", updatedAt: "2026-01-01",
		headRepositoryOwner: { login: "acme" }, repository: { name: "shop", owner: { login: "acme" } },
		commits: { totalCount: 1, nodes: [{ commit: { statusCheckRollup: { state: "SUCCESS" } } }] } };
	const data = {};
	for (const part of JSON.parse(input).query.split(/(?=p\\d+: repository)/).slice(1))
		data[part.split(":")[0]] = /pullRequest\\(number:/.test(part) ? { pullRequest: pull }
			: { defaultBranchRef: { name: "main" }, ref: null,
				pullRequests: { nodes: part.includes('"faster-cart"') ? [pull] : [] } };
	console.log(JSON.stringify({ data }));
});
`;
if (process.env.ROWS || process.env.LONG) {
	const bin = join(work, "bin");
	await mkdir(bin);
	await writeFile(join(bin, "gh.cjs"), GH);
	await writeFile(join(bin, "gh"), `#!/bin/sh\nexec "${process.execPath}" "${bin}/gh.cjs" "$@"\n`);
	await chmod(join(bin, "gh"), 0o755);
	process.env.PATH = [bin, process.env.PATH].join(delimiter);
}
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
		as: async (server, ctx) => {
			const me = await owner(server, ctx);
			const link = await server.client(me, ctx);
			// A made-up name: the owner has this computer's.
			await link.root(async (own) => {
				const self = withTicks(await own.get(Person, { person: me.person }), "rename");
				await self!.renamePerson({ name: "Ana" }, own);
			}, ctx);
			return { ...me, name: "Ana" };
		},
		// Design C draws at 1440 px; a phone at 390.
		viewport: { ...DESKTOP, width: Number(process.env.WIDTH ?? 1440) },
		colorScheme: "dark",
		allowWarnings: "pictures only",
		idleMs: 60_000,
	},
	context,
);
/** Each colour's contrast with the sidebar behind it, beside that of the icons without one, as the browser paints them. */
const CONTRAST = `(() => {
	const paint = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
	const light = (color) => {
		paint.clearRect(0, 0, 1, 1);
		paint.fillStyle = color;
		paint.fillRect(0, 0, 1, 1);
		const [r, g, b] = [...paint.getImageData(0, 0, 1, 1).data].map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	};
	const row = document.querySelector("[data-machines-ready]");
	const probe = row.appendChild(document.createElement("span"));
	let behind = row;
	while (behind !== null && /^(transparent|rgba\\(0, 0, 0, 0\\))$/.test(getComputedStyle(behind).backgroundColor)) behind = behind.parentElement;
	const back = light(getComputedStyle(behind ?? document.body).backgroundColor);
	const of = (color) => {
		probe.style.color = color;
		const front = light(getComputedStyle(probe).color);
		return ((Math.max(front, back) + 0.05) / (Math.min(front, back) + 0.05)).toFixed(1);
	};
	const all = { none: of("var(--semantic-color-text-secondary)") };
	for (const tint of ${JSON.stringify(TINTS)}) {
		probe.dataset.projectTint = tint;
		all[tint] = of("var(--project-tint)");
	}
	probe.remove();
	return JSON.stringify(all);
})()`;
const close = async () => {
	await page.close(context);
	await rm(copies, { recursive: true, force: true });
	await rm(work, { recursive: true, force: true });
};
/** Folds the sidebar away on a desktop, or brings it back. */
const TOGGLE = `document.querySelector("[data-coding-rail-collapse]").click()`;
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
	const suffix = [process.env.SPANISH && "es", process.env.STRENGTH && `look-${process.env.STRENGTH}`].filter(Boolean);
	const shot = async (name: string) => {
		await wait(900);
		await browser.screenshot(join(folder, `${[name, ...suffix].join("-")}.png`));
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
	const project = async (name: string, repo?: string, inside: WorkspaceId = root) => {
		const at = join(work, name);
		await mkdir(join(at, ".git"), { recursive: true });
		if (repo !== undefined) await writeFile(join(at, ".git/config"), `[remote "origin"]\n\turl = ${repo}\n`);
		return server.host.root(async (ctx) => {
			const made = { workspace: inside, name, input: { folder: ids.folder(at) }, by };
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
	if (process.env.MANY) {
		const list = (name: string, count: number) =>
			Array.from({ length: count }, (_, index) =>
				far(
					`${name}-${index}`,
					`${name} session ${index}`,
					index / 3,
					index % 3 === 0 ? undefined : `${name}-p${index % 5}`,
				),
			);
		for (const [name, count] of [
			["alpha", 60],
			["beta", 50],
			["gamma", 40],
		] as const)
			await machine(name, {
				sessions: list(name, count),
				projects: Array.from({ length: 5 }, (_, index) => ({ id: `${name}-p${index}`, name: `Project ${index}` })),
			});
		const own: WorkspaceId[] = [root];
		for (let index = 0; index < 5; index++) own.push(await project(`Project ${index}`));
		for (let index = 0; index < 150; index++)
			await session(own[index % own.length]!, `Own session ${index}`, index / 2);
		// Every project with a look: the most there is to draw.
		if (process.env.LOOKS)
			await server.host.root(
				async (ctx) =>
					(await ctx.get(MyPreferences, { key: "edgardo.machines.looks" as never })).set(
						{
							version: 1,
							value: [
								...own.slice(1),
								...["alpha", "beta", "gamma"].flatMap((name) =>
									[0, 1, 2, 3, 4].map((index) => `${name}-p${index}`),
								),
							].map((project) => ({ project, icon: "icon:rocket-launch", color: "teal" })),
						},
						ctx,
					),
				context,
				{ principal: page.as },
			);
		// Two levels of projects on each Pi, and one shown inside another machine's.
		if (process.env.INSIDE) {
			const value = ["alpha", "beta", "gamma"].flatMap((name) =>
				[1, 2, 3, 4].map((index) => ({ project: `${name}-p${index}`, parents: [`${name}-p0`] })),
			);
			value.push(...own.slice(2).map((each) => ({ project: each as string, parents: [own[1] as string] })));
			await server.host.root(
				async (ctx) =>
					(await ctx.get(MyPreferences, { key: "edgardo.machines.inside" as never })).set(
						{ version: 1, value },
						ctx,
					),
				context,
				{ principal: page.as },
			);
		}
		const measure = async (what: string) => {
			await page.open(`/at/w/${root}?app=${CodingApp}`);
			await there(`document.querySelector("[data-machines-ready]") !== null`);
			await there(`document.querySelectorAll("[data-remote-session]").length > 5`);
			const now = await browser.evaluate(`Math.round(performance.now())`);
			await wait(1_500);
			const more = await browser.evaluate(
				`JSON.stringify({ nodes: document.querySelector("[data-machines-ready]").querySelectorAll("*").length, rows: document.querySelectorAll("[data-machine-session], [data-remote-session]").length, heights: Object.fromEntries(["machine-session", "remote-session"].map((kind) => [kind, [...new Set([...document.querySelectorAll("[data-" + kind + "]")].map((each) => Math.round(each.getBoundingClientRect().height)))]])), labels: document.querySelectorAll("[data-on-machine]").length, heap: Math.round(performance.memory.usedJSHeapSize / 1e6) })`,
			);
			console.log(`${what}: all lists shown after ${now} ms, ${more}`);
		};
		await measure("warm-up");
		await measure("projects and chats");
		await server.host.root(
			async (ctx) =>
				(await ctx.get(MyPreferences, { key: "edgardo.machines.by-machine" as never })).set(
					{ version: 1, value: true },
					ctx,
				),
			context,
			{ principal: page.as },
		);
		await measure("grouped by machine, as before");
		process.exit(0);
	}
	const harbour = await machine("harbour", {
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
		archived: [{ id: "va", name: "Move the mail server", archivedAt: String(Date.now() - 90 * HOUR) }],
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
	await machine("mini", {
		sessions: [far("m1", "Draw the winter beds", 0.5, "mp")],
		projects: [{ id: "mp", name: "Garden", folder: "/Users/ana/work/garden" }],
		server: "pi-mini",
		root: "root-mini",
	});
	const garden = await project("Garden");
	await session(garden, "Plan the watering", 0.2);
	await session(garden, "Compare what every seed shop asks for the same tomatoes", 40, "failed");
	const shop = await project("webshop", "git@h.io:ana/webshop.git");
	const docs = await project("docs");
	await session(shop, "Keep the cart after sign-in", 1, "unread");
	await session(shop, "Prices with two currencies", 28);
	for (const [index, name] of ["Search: typos", "Refund button", "Order mails", "Slow pages", "Test data"].entries())
		await session(shop, name, 50 + index * 24);
	await session(docs, "Rewrite the setup guide", 9);
	await session(root, "What is new in the last release", 0.3);
	await session(root, "Why is the build slow", 2, "failed");
	await session(root, "Disk space", 4, "", harbour);
	for (const [index, name] of ["Names for the app", "Compare two hosts", "A letter", "Trip in June"].entries())
		await session(root, name, 40 + index * 20);

	const archive = (workspace: WorkspaceId, parent: WorkspaceId) =>
		server.host.root(async (ctx) => {
			const place = withTicks(await ctx.get(Workspace, { workspace: parent }), "move")!;
			await place.archiveWorkspace({ workspace, archived: true }, ctx);
		}, context);
	const prefer = (key: string, value: unknown) =>
		server.host.root(
			async (ctx) => (await ctx.get(MyPreferences, { key: key as never })).set({ version: 1, value }, ctx),
			context,
			{ principal: page.as },
		);
	const away = [await session(shop, "Try the image service", 300), await session(root, "Old questions", 400)] as const;
	await wait(500);
	await archive(away[0] as string as WorkspaceId, shop);
	await archive(away[1] as string as WorkspaceId, root);
	await server.host.root(
		async (ctx) =>
			makeThing(
				await ctx.get(Things, {}),
				DocumentKind,
				{ workspace: docs, name: "Style guide", input: {}, by },
				ctx,
			),
		context,
	);
	if (process.env.CHECK)
		await server.host.root(async (ctx) => {
			const made = { workspace: root, name: "Style of the house", input: {}, by };
			return makeThing(await ctx.get(Things, {}), DocumentKind, made, ctx);
		}, context);
	if (process.env.SPANISH) await prefer("pi.chrome.language", "es");
	if (process.env.STRENGTH)
		await prefer("edgardo.look.tint", { hue: "theme", strength: Number(process.env.STRENGTH) });
	const home = `/at/w/${root}?app=${CodingApp}`;
	const both = async (name: string) => {
		await browser.colorScheme("light");
		await shot(`${name}-light`);
		await browser.colorScheme("dark");
		await shot(`${name}-dark`);
	};
	if (process.env.INSIDE) {
		const atlas = await project("Atlas");
		const tides = await project("Tides", undefined, atlas);
		const maps = await project("Maps", undefined, atlas);
		const tiles = await project("Tiles", undefined, maps);
		await session(atlas, "Names for the next one", 6);
		await session(tides, "Widget for the lock screen", 0.6);
		await session(maps, "Offline routes", 2, "failed");
		await session(tiles, "Smaller tiles", 20);
		await prefer("edgardo.machines.looks", [
			{ project: atlas, icon: "icon:apps", color: "indigo" },
			{ project: tides, icon: "icon:water-drop", color: "teal" },
			{ project: garden, icon: "icon:potted-plant", color: "green" },
		]);
		// Garden, of this device and mini, and status-page, of harbour alone.
		await prefer("edgardo.machines.inside", [
			{ project: garden, parents: [atlas] },
			{ project: "vq", parents: [shop] },
		]);
		const ready = async () => {
			await shows('[data-remote-session="v1"]');
			await shows(`[data-machine-place="${atlas}"] [data-machine-place="${garden}"]`);
		};
		const menu = async (id: string) => {
			await browser.evaluate(
				`document.querySelector('[data-machine-place="${id}"] a').dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 90, clientY: 240 }))`,
			);
			await shows("[role=menuitem]");
			await there(`document.querySelectorAll("[role=menuitem]").length > 5`);
		};
		await page.open(home);
		await ready();
		await both("sidebar");
		await menu(garden);
		await shot("menu-shown");
		await page.open(home);
		await ready();
		await menu(tides);
		await shot("menu-sub-project");
		await page.open(home);
		await ready();
		await browser.evaluate(`document.querySelector('[data-machine-place="${atlas}"] [data-coding-fold]').click()`);
		await shot("folded");
		await browser.evaluate(`document.querySelector('[data-machine-place="${atlas}"] [data-coding-fold]').click()`);
		for (const [name, route] of [
			["window-inside", `project-inside/${garden}`],
			["window-sub-project-in-pi", `project-inside/${tides}`],
			["window-new", `sub-project/${atlas}`],
		] as const) {
			await page.open(`${home}&modal=edgardo.machines.${route}`);
			await ready();
			await shows("[role=dialog]");
			await both(name);
		}
		await page.open(home);
		await ready();
		await browser.click("button[data-coding-new]");
		await shows("button[data-coding-where]");
		await wait(900);
		await browser.click("button[data-coding-where]");
		await there(`document.body.innerText.includes("Garden · mini")`);
		await shot("new");
		await browser.type("[role=dialog] input", "atlas");
		await shot("new-atlas");
		await browser.size({ ...PHONE, width: Number(process.env.PHONE_WIDTH ?? 390), height: 874 });
		await page.open(home);
		await browser.click("[data-coding-rail-open]");
		await there(`document.querySelector('[data-sidebar-section="projects"]')?.checkVisibility() === true`);
		await both("sidebar-phone");
		await browser.evaluate(
			`[...document.querySelectorAll('[data-machine-place="${garden}"] button')].find((each) => each.getAttribute("aria-expanded") === null || each.getAttribute("aria-haspopup") !== null).click()`,
		);
		await wait(900);
		await shot("menu-phone");
		await page.open(`${home}&modal=edgardo.machines.sub-project/${atlas}`);
		await shows("[role=dialog]");
		await both("window-new-phone");
		await browser.size({ ...DESKTOP, width: 1280 });
		await prefer("edgardo.machines.by-machine", true);
		await page.open(home);
		await ready();
		await shot("by-machine");
		await close();
		process.exit(0);
	}
	if (process.env.FOLDS) {
		const inShop = await session(shop, "Which bank for refunds", 0.4);
		const chat = await session(root, "Names for the boat", 0.2);
		const captain = (name: string) =>
			server.host.root(async (ctx) => {
				const made = { kind: "edgardo.captains.captain", workspace: root, name, input: {}, by };
				return (await (await ctx.get(Things, {})).makeWorkspace(made as never, ctx)).workspace;
			}, context);
		const captains = [await captain("Harbour watch"), await captain("Night shift"), await captain("Lighthouse")];
		await prefer("edgardo.captains.groups", [
			{ id: "g1", name: "Coast", captains: [captains[0]] },
			{ id: "g2", name: "Inland", captains: [captains[1]] },
		]);
		/** Folds or unfolds as asked. */
		const set = async (name: string, isOpen: boolean) => {
			const button = `document.querySelector('[data-section-fold="${name}"]')`;
			await browser.evaluate(`${button}.getAttribute("aria-expanded") === "${!isOpen}" && ${button}.click()`);
			await there(`${button}.getAttribute("aria-expanded") === "${isOpen}"`);
		};
		const sizes = [
			["", { ...DESKTOP, width: 1280, height: 1000 }],
			["-phone", { ...PHONE, width: 402, height: 874 }],
		] as const;
		/** Opens `address` anew, as a reload does, with the sidebar in sight. */
		const visit = async (address: string, size: string) => {
			await page.open(address);
			if (size === "-phone") {
				await shows("[data-coding-rail-open]");
				await wait(600);
				await browser.click("[data-coding-rail-open]");
			}
			await there(`document.querySelector('[data-sidebar-section="projects"]')?.checkVisibility() === true`);
			await shows("[data-captain-group-fold]");
			await browser.evaluate(
				`(() => { const each = document.querySelector('[data-captain-label="g2"] [data-captain-group-fold]'); if (each.getAttribute("aria-expanded") === "true") each.click(); })()`,
			);
			await browser.evaluate(
				`document.querySelector('[data-sidebar-section="projects"]').scrollIntoView({ block: "${size === "" ? "nearest" : "start"}" })`,
			);
		};
		const heads = async (what: string) =>
			console.log(
				what,
				await browser.evaluate(
					`JSON.stringify([...document.querySelectorAll("[data-section-fold]")].map((each) => [each.innerText.replaceAll("\\n", " "), each.getAttribute("aria-expanded"), each.querySelector("[data-inside]")?.dataset.inside, Math.round(each.getBoundingClientRect().height)]))`,
				),
			);
		for (const [size, view] of sizes) {
			await browser.size(view);
			for (const [name, projectsOpen, chatsOpen] of [
				["both-open", true, true],
				["projects-folded", false, true],
				["chats-folded", true, false],
			] as const) {
				await visit(home, size);
				await set("projects", projectsOpen);
				await set("chats", chatsOpen);
				await both(`${name}${size}`);
			}
		}
		await agentAsks(server.host, inShop, Question, { input: { question: "Which bank?" }, why: "To go on" }, context);
		for (const [size, view] of sizes) {
			await browser.size(view);
			await visit(home, size);
			await set("projects", false);
			await set("chats", false);
			await visit(home, size);
			await shows('[data-section-fold="projects"] [data-inside="asks"]');
			await heads(`both folded, after a reload${size}:`);
			await both(`both-folded-waiting${size}`);
			await visit(`/at/w/${chat}?app=${CodingApp}`, size);
			await shows(`[data-sidebar-section="chats"] [data-machine-session="${chat}"]`);
			await both(`open-chat-in-folded${size}`);
			await visit(`/at/w/${inShop}?app=${CodingApp}`, size);
			await shows(`[data-sidebar-section="projects"] [data-machine-session="${inShop}"]`);
			await both(`open-project-session-in-folded${size}`);
			if (size !== "") continue;
			await visit(`${home}&modal=edgardo.machines.remote/session/${root}/${harbour}/v3`, size);
			await shows('[data-sidebar-section="chats"] [data-remote-session="v3"]');
			await shot("remote-in-folded");
		}
		await browser.size(sizes[0][1]);
		await visit(home, "");
		console.log(
			"sections:",
			await browser.evaluate(
				`[...document.querySelectorAll("[data-coding-section]")].map((each) => each.dataset.codingSection).join(" ")`,
			),
		);
		await browser.click('[data-section-menu="projects"]');
		await shows("[role=menuitem]");
		await shot("menu-while-folded");
		console.log("errors:", browser.errors.join("\n").slice(0, 2_000));
		await close();
		process.exit(0);
	}
	if (process.env.LONG) {
		const upstairs = await machine("Studio workstation upstairs", { sessions: [], projects: [] });
		const away = await machine("Travel laptop in the blue bag", {
			sessions: [],
			projects: [],
			why: "Connection timed out.",
		});
		const seeds = await project("seed-shop with a long name");
		const pages = await project("pages of the shop", undefined, seeds);
		const checkout = await project("photos for the pages", undefined, pages);
		const ask = async (of: string) =>
			agentAsks(server.host, of as never, Question, { input: { question: "Which?" }, why: "To go on" }, context);
		await ask(await session(checkout, "Spring catalogue for the whole year", 0, "", upstairs));
		await ask(await session(checkout, "Stock count", 3, "", away));
		await session(checkout, "Packing slip", 2, "", upstairs);
		/** In each of the three, a checkout on the branch with a pull request: a session that asks and one that is back. */
		for (const [folder, workspace] of [
			["seed-shop with a long name", seeds],
			["pages of the shop", pages],
			["photos for the pages", checkout],
		] as const) {
			const git = (...args: string[]) =>
				execFileSync("git", ["-C", join(work, folder), ...args], { stdio: "ignore" });
			git("init", "-b", "faster-cart");
			git("remote", "add", "origin", "git@github.com:acme/shop.git");
			const provider = await testModelProvider(
				server,
				{ workspace, by: { ...by, name: "Ana" }, name: "Done", script: ["Done."] },
				context,
			);
			for (const state of ["asks", "back"]) {
				const badged = await server.host.root(async (ctx) => {
					const model = { provider, model: ids.model("faux-1"), thinking: "off" as const };
					const name = `Faster checkout of the cart, ${state}`;
					const things = await ctx.get(Things, {});
					const made = { workspace, name, input: { model }, by };
					const row = (await makeWorkspace(things, SessionWorkspace, made as never, ctx)).workspace;
					const control = await ctx.get(SessionControl, { session: sessionOf(row) });
					await control.send({ text: "Go", author: { ...by, name: "Ana" }, requestId: "go" }, ctx);
					return row;
				}, context);
				if (state === "asks") await ask(badged);
				await server.host.root(
					async (ctx) => {
						const marks = await ctx.get(MyMarks, {});
						const back = JSON.stringify({ kind: "back", why: "time" });
						const at = { workspace: badged, row: badged };
						await marks.set({ ...at, mark: SnoozeTerms.name, value: back }, ctx);
						await marks.set({ ...at, mark: Snoozed.name, value: true }, ctx);
					},
					context,
					{ principal: page.as },
				);
			}
		}
		const failed = (await session(root, "Why is the build slow", 0.5)) as string as WorkspaceId;
		await server.host.root(async (ctx) => {
			const summary = {
				run: "failed",
				busy: 0,
				answeredAt: epochOf(0),
				main: ROOT_MAIN,
				reason: "the_model_gave_no_answer",
			};
			const facts = { row: failed, touchedAt: epochOf(Date.now() - HOUR / 2), attention: "failed", summary };
			await setRowFacts(await ctx.get(Things, {}), SessionWorkspace, facts as never, ctx);
		}, context);
		await session(root, "Plan the move to the new house", 1, "", away);
		await session(root, "Which bike lock", 2, "", upstairs);
		for (const [name, view] of [
			["long", { ...DESKTOP, width: 1440, height: 900 }],
			["long-phone", { ...PHONE, width: 390, height: 874 }],
			["long-narrow", { ...PHONE, width: 320, height: 1200 }],
		] as const) {
			await browser.size(view);
			await page.open(home);
			if (name !== "long") {
				await shows("[data-coding-rail-open]");
				await wait(600);
				await browser.click("[data-coding-rail-open]");
			}
			await shows('[data-pull-badge="48215"]');
			await shows("[data-session-status]");
			await both(name);
			// What the pictures show, measured: each name's width, ⋯ inside its row, the list not scrolling sideways.
			console.log(
				name,
				await browser.evaluate(
					`JSON.stringify([...document.querySelectorAll("[data-session-row]")].filter((row) => row.checkVisibility()).map((row) => { const name = row.querySelector("[data-coding-row-name]"); const dots = row.querySelector("[data-coding-more]")?.getBoundingClientRect(); const box = row.getBoundingClientRect(); let side = 0; for (let each = row.parentElement; each !== null; each = each.parentElement) if (getComputedStyle(each).overflowX !== "visible") side = Math.max(side, each.scrollWidth - each.clientWidth); const level = row.closest("[data-level]")?.dataset.level ?? 0; return [Number(level), Math.round(name.getBoundingClientRect().width), name.scrollWidth, Math.round(box.width), dots === undefined ? 0 : Math.round(dots.right - box.right), side]; }).filter(([level, wide, all, , past, side]) => past > 0 || side > 0 || wide < Math.min(96, all)))`,
				),
			);
			if (name === "long") {
				const at = JSON.parse(
					(await browser.evaluate(
						`(() => { const all = [...document.querySelectorAll("[data-coding-row-name]")].filter((e) => e.textContent.startsWith("Faster checkout")); const box = all.at(-1).getBoundingClientRect(); return JSON.stringify([box.x + 4, box.y + box.height / 2]); })()`,
					)) as string,
				) as [number, number];
				await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: at[0], y: at[1] });
				await shot("long-pointed");
			}
			await browser.evaluate(
				`[...document.querySelectorAll('[data-sidebar-section="chats"]')].at(-1).scrollIntoView({ block: "end" })`,
			);
			await both(`${name}-chats`);
		}
		// A finger on each kind of part, on a phone: it leads where the row's name does.
		await browser.size({ ...PHONE, width: Number(process.env.PHONE_WIDTH ?? 390), height: 874 });
		const tapped: string[] = [];
		for (const part of [
			"[data-on-machine]",
			"[data-session-status]",
			"[data-snooze-back]",
			"[data-coding-session-time]",
			"[data-session-detail] > span",
		]) {
			await page.open(home);
			await shows("[data-coding-rail-open]");
			await wait(600);
			await browser.click("[data-coding-rail-open]");
			await shows(`[data-coding-drawer-kept] [data-session-row] ${part}`);
			await wait(900);
			const found = (await browser.evaluate(
				`(() => { for (const each of document.querySelectorAll('[data-coding-drawer-kept] [data-session-row] ' + ${JSON.stringify(part)})) { each.scrollIntoView({ block: "center" }); const box = each.getBoundingClientRect(); const y = box.y + box.height / 2; const end = each.parentElement.getBoundingClientRect(); const row = each.closest("[data-session-row]"); if (box.width >= 4 && y >= end.top && y <= end.bottom) { return JSON.stringify([box.x + box.width / 2, y, row.querySelector("a[data-coding-row]").getAttribute("data-coding-row"), row.contains(document.elementFromPoint(box.x + box.width / 2, y)), Math.round(box.width)]); } } return "null"; })()`,
			)) as string;
			const at = JSON.parse(found) as [number, number, string, boolean, number] | null;
			if (at === null) {
				tapped.push(`${part}: none seen`);
				continue;
			}
			const [x, y, row, own, width] = at;
			console.log("tap", part, width, own ? "on its row" : "NOT on its row");
			await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
			await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
			await wait(1500);
			const path = (await browser.evaluate("location.pathname")) as string;
			tapped.push(`${part}: ${path.includes(row) ? "opens its session" : `went to ${path}`}`);
		}
		console.log("taps:", tapped.join(" | "));
		console.log("errors:", browser.errors.join("\n").slice(0, 2_000));
		await close();
		process.exit(0);
	}
	if (process.env.ROWS) {
		/** What a session's worker would say of it. */
		const says = (of: string, state: "working" | "failed", reason?: string) =>
			server.host.root(async (ctx) => {
				const row = of as WorkspaceId;
				const why = reason === undefined ? {} : { reason };
				const run = state === "working" ? "busy" : "failed";
				const summary = { run, busy: state === "working" ? 1 : 0, answeredAt: epochOf(0), main: ROOT_MAIN, ...why };
				const touchedAt = epochOf(Date.now() - HOUR);
				const facts = { row, touchedAt, attention: state, summary };
				await setRowFacts(await ctx.get(Things, {}), SessionWorkspace, facts as never, ctx);
			}, context);
		const seeds = await project("seed-shop");
		const pages = await project("pages", undefined, seeds);
		const photos = await project("photos", undefined, pages);
		const notes = await project("field-notes");
		const tint = (of: WorkspaceId, icon: string, color: string) => ({ project: of, icon, color });
		await session(photos, "Spring catalogue", 0);
		/** A session in its project's folder whose agent answers by `script`, and is asked to start. */
		const runs = async (workspace: WorkspaceId, name: string, script: string[]) => {
			const provider = await testModelProvider(
				server,
				{ workspace, by: { ...by, name: "Ana" }, name, script },
				context,
			);
			const model = { provider, model: ids.model("faux-1"), thinking: "off" as const };
			await server.host.root(async (ctx) => {
				const made = { workspace, name, input: { model }, by };
				const things = await ctx.get(Things, {});
				const row = (await makeWorkspace(things, SessionWorkspace, made as never, ctx)).workspace;
				const control = await ctx.get(SessionControl, { session: sessionOf(row) });
				await control.send({ text: name, author: { ...by, name: "Ana" }, requestId: name }, ctx);
			}, context);
		};
		const checkout = await project("checkout");
		const git = (...args: string[]) =>
			execFileSync("git", ["-C", join(work, "checkout"), ...args], { stdio: "ignore" });
		git("init", "-b", "faster-cart");
		git("remote", "add", "origin", "git@github.com:acme/shop.git");
		await runs(checkout, "Faster checkout", ["Done."]);
		await runs(seeds, "Packing slip", [callAnswer("bash", { command: "sleep 90" })]);
		await session(seeds, "Stock count", 3);
		await agentAsks(
			server.host,
			await session(seeds, "Refund mails", 0.1),
			Question,
			{
				input: { question: "Refund in full?" },
				why: "To go on",
			},
			context,
		);
		await says(await session(root, "Why is the build slow", 2), "failed", "the_model_gave_no_answer");
		await session(root, "Letter to the landlord", 26);
		await session(notes, "Frost dates", 0.7);
		// Read once, then out of reach: what it had stays listed.
		const sessions = [far("m1", "Tax letter", 4), far("m2", "Which bike lock", 5)];
		const mini = await server.host.root(async (ctx) => {
			const input = { pi: JSON.stringify({ sessions, projects: [] }) };
			const things = await ctx.get(Things, {});
			return (await makeThing(things, OtherMachine, { workspace: root, name: "mini", input, by }, ctx)).thing;
		}, context);
		await page.open(home);
		await shows('[data-remote-session="m1"]');
		await server.host.root(
			async (ctx) => {
				const at = { workspace: root, thing: mini as never };
				const held = withTicks(await ctx.get(OtherMachine.contract, at), "edit");
				await held!.setPi(
					{ pi: JSON.stringify({ sessions: [], projects: [], why: "Connection timed out." }) },
					ctx,
				);
			},
			context,
			{ principal: page.as },
		);
		await prefer("edgardo.machines.looks", [
			tint(seeds, "icon:eco", "green"),
			tint(notes, "letters:FN", "blue"),
			tint(checkout, "", "orange"),
			tint(pages, "icon:rocket-launch", ""),
		]);
		for (const [name, view] of [
			["rows", { ...DESKTOP, width: Number(process.env.WIDTH ?? 1440), height: 1400 }],
			["rows-phone", { ...PHONE, width: Number(process.env.PHONE_WIDTH ?? 390), height: 874 }],
		] as const) {
			await browser.size(view);
			await page.open(home);
			if (name === "rows-phone") {
				await shows("[data-coding-rail-open]");
				await wait(600);
				await browser.click("[data-coding-rail-open]");
			}
			await there(`document.querySelector('[data-sidebar-section="chats"]')?.textContent.includes("mini offline")`);
			await shows('[data-session-detail="failed"]');
			await there(`document.querySelector('[data-session-detail="working"]')?.textContent === "Running a command"`);
			if (existsSync(resolve(HERE, "../pi-roam-pull-requests"))) await shows('[data-pull-badge="12"]');
			// One folded project, for what a folded one says.
			await browser.evaluate(`document.querySelector('button[aria-label="Hide what is in Garden"]')?.click()`);
			await both(name);
		}
		await browser.size({ ...DESKTOP, width: Number(process.env.WIDTH ?? 1440), height: 900 });
		await page.open(home);
		await shows('[data-session-detail="working"]');
		await shows('[data-remote-session="m2"]');
		for (const [name, words] of [
			["rows-hover-one-line", "Stock count"],
			["rows-hover-two-lines", "Packing slip"],
		] as const) {
			const at = JSON.parse(
				(await browser.evaluate(
					`(() => { const row = [...document.querySelectorAll("[data-coding-row-name]")].find((e) => e.textContent === ${JSON.stringify(words)}); const box = row.getBoundingClientRect(); return JSON.stringify([box.x + 4, box.y + box.height / 2]); })()`,
				)) as string,
			) as [number, number];
			await browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: at[0], y: at[1] });
			await shot(name);
		}
		// Quiet look's Activity, where it stands beside: one count's list, with the rows of this plugin in it.
		if (process.env.ALONGSIDE) {
			await browser.click('[data-look-count="failed"]');
			await shows('[data-look-popover="failed"]');
			await shot("rows-activity");
		}
		console.log("errors:", browser.errors.join("\n").slice(0, 2_000));
		await close();
		process.exit(0);
	}
	if (process.env.SNOOZE) {
		const set = (row: string, mark: string, value: unknown) =>
			server.host.root(
				async (ctx) => {
					const workspace = row as WorkspaceId;
					await (await ctx.get(MyMarks, {})).set({ workspace, row: workspace, mark, value }, ctx);
				},
				context,
				{ principal: page.as },
			);
		const snooze = async (row: string, terms: Terms) => {
			await set(row, SnoozeTerms.name, JSON.stringify(terms));
			await set(row, Snoozed.name, true);
		};
		const until = (time: number): Terms => ({ kind: "until", at: Date.now(), until: time, answered: 0 });
		const times = new Map(choicesAt(Date.now()).map(({ id, until: time }) => [id, time]));
		const plan = await session(root, "Plan the move", 5);
		await snooze(plan, { kind: "back", why: "time" });
		await snooze(await session(garden, "Order the seeds", 60), { kind: "back", why: "answer" });
		await snooze(await session(root, "Renew the domain", 30), until(times.get("tomorrow")!));
		await snooze(
			await session(shop, "Translate the checkout", 7),
			until(times.get("monday") ?? times.get("tomorrow")!),
		);
		await snooze(await session(docs, "Wait for the review", 3), until(0));
		const captain = await server.host.root(async (ctx) => {
			const made = { kind: "edgardo.captains.captain", workspace: root, name: "Harbour watch", input: {}, by };
			return (await (await ctx.get(Things, {})).makeWorkspace(made as never, ctx)).workspace;
		}, context);
		const crew = await session(captain, "Check the lights", 2);
		await snooze(crew, until(0));
		const ready = async () => {
			await shows('[data-remote-session="v1"]');
			await shows("[data-snoozed-count]");
		};
		const unfold = async () => {
			await browser.evaluate(
				`(() => { const each = document.querySelector("[data-snoozed-count] button"); if (each.getAttribute("aria-expanded") === "false") each.click(); })()`,
			);
			await shows("[data-snoozed-count] [data-snoozed-until]");
			await browser.evaluate(
				`[...document.querySelectorAll("[data-snoozed-count] [data-snoozed-until]")].at(-1).scrollIntoView({ block: "end" })`,
			);
		};
		const menu = async (row: string) => {
			await browser.evaluate(
				`document.querySelector('${row} a').dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 90, clientY: 240 }))`,
			);
			await there(`document.querySelectorAll("[role=menuitem]").length > 4`);
		};
		const items = () =>
			browser.evaluate(`[...document.querySelectorAll("[role=menuitem]")].map((e) => e.innerText).join(" | ")`);
		await browser.size({ ...DESKTOP, width: Number(process.env.WIDTH ?? 1440), height: 1250 });
		await page.open(home);
		await ready();
		await both("sidebar-folded");
		await unfold();
		await shows("[data-snoozed-until]");
		await both("sidebar");
		for (const part of ["fold", "done"]) {
			await shows(`[data-captain-${part}]`);
			await browser.evaluate(
				`document.querySelector('[data-captain-${part}]:is([aria-expanded="false"])')?.click()`,
			);
		}
		await there(`document.body.innerText.includes("Check the lights")`);
		console.log("snoozed:", await browser.evaluate(`document.querySelector("[data-snoozed-count]").innerText`));
		console.log(
			"the captain's crew:",
			await browser.evaluate(
				`document.querySelector('[data-coding-section="edgardo.captains.captains"]')?.innerText.replaceAll("\\n", " | ")`,
			),
		);
		await menu(`[data-machine-session="${plan}"]`);
		await shot("menu");
		console.log("menu:", await items());
		await page.open(home);
		await ready();
		await unfold();
		await shows("[data-snoozed-until]");
		await menu(`[data-snoozed-count] [data-machine-session]`);
		await shot("menu-snoozed");
		await page.open(`${home}&modal=edgardo.machines.snooze/${plan}`);
		await shows("[data-snooze-choice]");
		await both("window");
		await page.open(`/at/w/${plan}?app=${CodingApp}`);
		await ready();
		await there(`document.querySelector('[data-machine-session="${plan}"] [data-snooze-back]') === null`);
		await browser.evaluate(`document.querySelector("[data-command-menu-button]").click()`);
		await shows("[role=dialog] input");
		await browser.type("[role=dialog] input", process.env.SPANISH ? "posponer" : "snooze");
		await shot("command");
		await browser.evaluate(
			`[...document.querySelectorAll("[role=option]")].find((e) => /Snooze|Posponer/.test(e.textContent)).click()`,
		);
		await shows('[data-snooze-choice="tomorrow"]');
		await wait(600);
		await browser.click('[data-snooze-choice="tomorrow"]');
		await there(`decodeURIComponent(location.pathname).includes("~new")`);
		await there(`document.querySelector("[data-snoozed-count]").dataset.snoozedCount === "4"`);
		await shot("after");
		await browser.evaluate(`document.querySelector("[data-command-menu-button]").click()`);
		await shows("[role=dialog] input");
		await browser.type("[role=dialog] input", "Plan the move");
		await there(
			`[...document.querySelectorAll("[role=option]")].some((e) => e.textContent.includes("Plan the move"))`,
		);
		await shot("search");
		await browser.size({ ...PHONE, width: Number(process.env.PHONE_WIDTH ?? 390), height: 874 });
		await page.open(home);
		await browser.click("[data-coding-rail-open]");
		await there(`document.querySelector('[data-sidebar-section="projects"]')?.checkVisibility() === true`);
		await both("sidebar-phone-top");
		await unfold();
		await both("sidebar-phone");
		await page.open(`${home}&modal=edgardo.machines.snooze/${plan}`);
		await shows("[data-snooze-choice]");
		await both("window-phone");
		await browser.size({ ...DESKTOP, width: Number(process.env.WIDTH ?? 1440), height: 1250 });
		await prefer("edgardo.machines.by-machine", true);
		await prefer("edgardo.machines.all-places", true);
		await page.open(home);
		await ready();
		await browser.evaluate(`document.querySelector("[data-machines-places] button").click()`);
		await wait(500);
		await unfold();
		await shot("by-machine");
		console.log("errors:", browser.errors.join("\n").slice(0, 2_000));
		await close();
		process.exit(0);
	}
	if (process.env.LOOKS) {
		const game = await project("Game night");
		const site = await project("Old site");
		const cart = await session(game, "Rules for two players", 3);
		await session(site, "Redirects", 12);
		await prefer("edgardo.machines.looks", [
			{ project: shop, icon: "icon:storefront", color: "blue" },
			{ project: garden, icon: "icon:potted-plant", color: "green" },
			{ project: docs, icon: "letters:Do", color: "purple" },
			{ project: "vq", icon: "icon:monitoring", color: "" },
			{ project: game, icon: "emoji:🎲", color: "orange" },
			{ project: site, icon: "", color: "yellow" },
		]);
		const ready = async () => {
			await shows('[data-remote-session="v1"]');
			await shows("[data-project-look]");
		};
		await page.open(home);
		await ready();
		// Not by the pointer: a hovered row shows its fold in place of its icon.
		for (const each of [docs, site])
			await browser.evaluate(`document.querySelector('[data-machine-place="${each}"] [data-coding-fold]').click()`);
		await both("sidebar-looks");
		console.log("contrast, dark:", await browser.evaluate(CONTRAST));
		await browser.colorScheme("light");
		console.log("contrast, light:", await browser.evaluate(CONTRAST));
		await page.open(`${home}&modal=edgardo.machines.project-look/${shop}`);
		await shows("[data-look-preview]");
		await both("window");
		await page.open(home);
		await ready();
		await browser.click("button[data-coding-new]");
		await shows("button[data-coding-where]");
		await wait(900);
		await browser.click("button[data-coding-where]");
		await there(`document.body.innerText.includes("Garden · mini")`);
		await shot("new-looks");
		await page.open(`/at/w/${cart}?app=${CodingApp}`);
		await ready();
		await browser.evaluate(TOGGLE);
		await wait(1_500);
		// Opened, the session has set its own state: now one that failed, for its mark beside the project's icon.
		await server.host.root(async (ctx) => {
			const summary = { run: "failed", busy: 0, answeredAt: epochOf(0), main: ROOT_MAIN } as const;
			const facts = { row: cart, touchedAt: epochOf(Date.now()), attention: "failed", summary } as const;
			await setRowFacts(await ctx.get(Things, {}), SessionWorkspace, facts as never, ctx);
		}, context);
		await shows('[data-coding-title-mark="failed"]');
		await shot("title-collapsed");
		await browser.size({ ...PHONE, width: Number(process.env.PHONE_WIDTH ?? 390), height: 874 });
		await page.open(`/at/w/${cart}?app=${CodingApp}`);
		await shows("[data-coding-rail-open]");
		await shot("title-phone");
		await page.open(home);
		await browser.click("[data-coding-rail-open]");
		await there(`document.querySelector('[data-sidebar-section="projects"]')?.checkVisibility() === true`);
		await both("sidebar-looks-phone");
		await page.open(`${home}&modal=edgardo.machines.project-look/${shop}`);
		await shows("[data-look-preview]");
		await both("window-phone");
		await browser.size({ ...DESKTOP, width: 1280 });
		await page.open(home);
		await shows("[data-coding-compact-top]");
		await browser.evaluate(TOGGLE);
		await ready();
		await browser.evaluate(
			`document.querySelectorAll('[data-sidebar-section="projects"] [data-coding-fold][aria-expanded="true"]').forEach((each) => each.click())`,
		);
		await both("sidebar-folded");
		await prefer("edgardo.machines.by-machine", true);
		await prefer("edgardo.machines.all-places", true);
		await page.open(home);
		await ready();
		await browser.evaluate(`document.querySelector("[data-machines-places] button").click()`);
		await shot("by-machine-looks");
		await close();
		process.exit(0);
	}
	if (process.env.CHECK) {
		// Where what "All places" showed is found without it.
		await page.open(home);
		await shows(`[data-machine-place="${docs}"]`);
		await browser.evaluate(`document.querySelector("[data-command-menu-button]").click()`);
		await shows("[role=dialog] input");
		await browser.type("[role=dialog] input", "Style");
		await wait(1_500);
		console.log(
			"search:",
			await browser.evaluate(`document.querySelector("[role=dialog]").innerText.replaceAll("\\n", " | ")`),
		);
		await page.open(home);
		await shows(`[data-machine-place="${docs}"]`);
		await browser.evaluate(
			`document.querySelector('[data-machine-place="${docs}"] a').dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 60, clientY: 170 }))`,
		);
		await shows("[role=menuitem]");
		console.log(
			"menu:",
			await browser.evaluate(
				`[...document.querySelectorAll("[role=menuitem]")].map((e) => e.innerText).join(" | ")`,
			),
		);
		await browser.evaluate(
			`[...document.querySelectorAll("[role=menuitem]")].find((e) => e.innerText === "Settings").click()`,
		);
		await wait(1_500);
		console.log(
			"settings:",
			await browser.evaluate(
				`(document.querySelector("main") ?? document.body).innerText.slice(0, 700).replaceAll("\\n", " | ")`,
			),
		);
		console.log("settings has it:", await browser.evaluate(`document.body.innerText.includes("Style guide")`));
		await browser.screenshot(join(folder, "check-settings.png"));
		await page.open(home);
		await shows("[data-coding-rail-foot]");
		await browser.evaluate(`[...document.querySelectorAll("[data-coding-rail-foot] :is(a, button)")].at(-1).click()`);
		await wait(2_000);
		await browser.screenshot(join(folder, "check-global.png"));
		console.log(
			"global settings has it:",
			await browser.evaluate(`document.body.innerText.includes("Style of the house")`),
		);
		await page.open(`/at/w/${docs}?app=${CodingApp}`);
		await shows("[data-command-menu-button]");
		await browser.evaluate(`document.querySelector("[data-command-menu-button]").click()`);
		await shows("[role=dialog] input");
		await browser.type("[role=dialog] input", "Style");
		await wait(3_000);
		console.log(
			"search in project:",
			await browser.evaluate(`document.querySelector("[role=dialog]").innerText.replaceAll("\\n", " | ")`),
		);
		process.exit(0);
	}
	await page.open(home);
	await shows('[data-remote-session="v1"]');
	await shows("[data-machine-away]");
	await there(`document.querySelectorAll('[data-sidebar-section="projects"] [data-remote-project]').length === 1`);
	await shot("sidebar");
	await browser.evaluate(
		`[...document.querySelectorAll('[data-sidebar-section="chats"] [data-older-list] > button')].at(-1).click()`,
	);
	await shows("[data-archived]");
	await browser.evaluate(`document.querySelector("[data-older-action]")?.scrollIntoView({ block: "end" })`);
	await shot("older");
	await page.open(home);
	await shows('[data-remote-session="v1"]');
	await browser.click("button[data-coding-new]");
	const choice = async () => {
		await shows("button[data-coding-where]");
		await wait(900);
		await browser.click("button[data-coding-where]");
		await shows("[role=option]");
	};
	await choice();
	await there(`document.body.innerText.includes("Garden · mini")`);
	await shot("new");
	await browser.type("[role=dialog] input", "garden");
	await shot("new-garden");
	await browser.evaluate(
		`[...document.querySelectorAll("[role=option]")].find((each) => each.textContent.startsWith("Garden · mini")).click()`,
	);
	await shows("[data-start-machine]");
	await shot("new-there");
	await page.open(home);
	await shows('[data-remote-session="v1"]');
	await browser.click("button[data-coding-new]");
	await choice();
	await browser.evaluate(
		`[...document.querySelectorAll("[role=option]")].find((each) => each.textContent.startsWith("New project") || each.textContent.startsWith("Nuevo proyecto")).click()`,
	);
	await shows("[role=dialog] form, [role=dialog] input");
	await shot("new-project");
	await page.open(home);
	await shows('[data-remote-session="v1"]');
	await browser.click('[data-section-menu="chats"]');
	await shows("[data-section-action]");
	await shot("menu-chats");
	await page.open(`${home}&modal=edgardo.machines.machines`);
	await shows("[data-machine-row]");
	await shot("machines");
	await page.open(home);
	await shows('[data-remote-session="v1"]');
	await browser.colorScheme("light");
	await shot("sidebar-light");
	await page.open(`${home}&modal=edgardo.machines.project/${shop}`);
	await shows("[data-project-member]");
	await shot("project");
	await browser.colorScheme("dark");
	await browser.size({ ...PHONE, width: Number(process.env.PHONE_WIDTH ?? 390), height: 874 });
	await shot("project-phone");
	await page.open(home);
	await browser.click("[data-coding-rail-open]");
	await there(`document.querySelector('[data-sidebar-section="projects"]')?.checkVisibility() === true`);
	await shot("sidebar-phone");
	await browser.click("button[data-coding-new]");
	await choice();
	await there(`document.body.innerText.includes("Garden · mini")`);
	await shot("new-phone");
	await page.open(`${home}&modal=pi.chrome.me/preferences`);
	await shows("[data-machines-preference]");
	await browser.evaluate(`document.querySelector("[data-machines-preference]").scrollIntoView({ block: "center" })`);
	await shot("preferences-phone");
} finally {
	await close();
}
