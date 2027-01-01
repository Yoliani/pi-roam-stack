// The plugin end to end on a throwaway Pi with stand-in CLIs. Writes pictures:
// `CHROMIUM_BIN=<chromium> npm run shots -- [folder]`; `BESIDE=<plugin folder>` loads another plugin too. Your own Pi and accounts are never touched.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, delimiter, join, resolve } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, openPage, owner } from "@earendil-works/pi-roam/v1/testing";
import { fakeClis } from "./fake-clis.ts";

const HERE = resolve(import.meta.dirname, "..");
const folder = resolve(process.argv[2] ?? "/tmp/pi-roam-usage");
await mkdir(folder, { recursive: true });
const temporary = await mkdtemp(join(tmpdir(), "usage-"));
process.env.PATH = [await fakeClis(join(temporary, "bin")), process.env.PATH].join(delimiter);
const plugins: string[] = [];
for (const from of [HERE, ...(process.env.BESIDE === undefined ? [] : [resolve(process.env.BESIDE)])]) {
	const to = join(temporary, basename(from));
	await cp(from, to, { recursive: true, filter: (path) => !/\/(node_modules|test|\.git)$/.test(path) });
	plugins.push(to);
}

for (const [name, viewport] of [
	["desktop", DESKTOP],
	["phone", { ...DESKTOP, width: 390, height: 844, phone: true }],
] as const) {
	const page = await openPage(
		{ plugins, as: owner, viewport, colorScheme: "dark", allowWarnings: "pictures only", idleMs: 60_000 },
		context,
	);
	const { browser, server } = page;
	const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
	const shot = async (what: string) => {
		await wait(600);
		await browser.screenshot(join(folder, `${name}-${what}.png`));
	};
	const until = async (test: string) => {
		for (let tries = 0; tries < 40; tries++) {
			if (await browser.evaluate(test)) return;
			await wait(500);
		}
		await shot("failed");
		console.log("page errors:", browser.errors, "server errors:", server.errors, server.pageErrors);
		assert.fail(`never: ${test}`);
	};
	try {
		// A session in the coding app, whose title bar shares its row with the app's tabs.
		const session = await server.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const by = { kind: "person", person: page.as.person } as const;
			const pi = await things.pi({}, ctx);
			const folder = ids.folder(server.home);
			const project = await makeWorkspace(
				things,
				Project,
				{ workspace: pi, name: "Notes", input: { folder }, by },
				ctx,
			);
			const at = { workspace: project.workspace, name: "Weekly notes", input: {}, by };
			return (await makeWorkspace(things, SessionWorkspace, at, ctx)).workspace;
		}, context);
		await page.open(`/at/w/${session}`);
		const phone = name === "phone";
		if (phone) await browser.click("[data-coding-rail-open]");
		await until(`document.querySelector("[data-usage-left]") !== null`);
		await shot("ring");
		await browser.colorScheme("light");
		await shot("ring-light");
		await browser.click("[data-usage-ring]");
		await until(`document.querySelectorAll("[data-usage-panel] [data-usage-limit]").length === 9`);
		await shot("panel-light");
		await browser.colorScheme("dark");
		await shot("panel");
		await browser.click("[data-usage-show=antigravity]");
		await until(`document.querySelector("[data-usage-ring=antigravity] [data-usage-other]") !== null`);
		await shot("other-agent");
		if (!phone) {
			await browser.escape();
			await browser.click("[data-coding-rail-collapse]");
			await shot("collapsed");
			await browser.click("[data-usage-ring]");
			await shot("collapsed-panel");
		}
		await page.open("/");
		await until(`document.querySelector("[data-usage-button]") !== null`);
		await shot("home");
		console.log(name, "page errors:", browser.errors, "server errors:", server.errors, server.pageErrors);
	} finally {
		await page.close(context);
	}
}
await rm(temporary, { recursive: true, force: true });
