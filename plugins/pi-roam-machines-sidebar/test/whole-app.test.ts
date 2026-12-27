// A project's look in the whole app, over what a component's page doesn't have: a reload, the window's own frame, the title
// bar, and a person who isn't the owner, beside the owner's own choice.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, openPage, owner, PHONE, person, type TestServer } from "@earendil-works/pi-roam/v1/testing";

const HERE = resolve(import.meta.dirname, "..");
const KEY = "edgardo.machines.looks" as never;

/** `who`'s own object for their looks. */
const looksOf = <T>(server: TestServer, who: PiRoamPrincipal, use: (value: readonly unknown[]) => T) =>
	server.host.root(
		async (ctx) =>
			use((await until((await ctx.get(MyPreferences, { key: KEY })).current, () => true, ctx)).value as []),
		context,
		{ principal: who },
	);

it("keeps a person's look over a reload and shows it in the title bar, whatever the owner chose", async () => {
	const folder = await mkdtemp(join(tmpdir(), "machines-whole-"));
	const plugin = join(folder, "pi-roam-machines-sidebar");
	await cp(HERE, plugin, { recursive: true, filter: (from) => !/\/(node_modules|test|\.git)$/.test(from) });
	await mkdir(join(folder, "shop"));
	const pi = (server: Pick<TestServer, "host">) =>
		server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const page = await openPage(
		{
			plugins: [plugin],
			as: async (server, ctx) => person(server, { name: "Berta", in: [await pi(server)] }, ctx),
			viewport: DESKTOP,
		},
		context,
	);
	try {
		const { browser, server } = page;
		const root = await pi(server);
		const me = await owner(server, context);
		const by = { kind: "person", person: me.person } as const;
		const make = <T extends object>(
			kind: typeof Project | typeof SessionWorkspace,
			workspace: WorkspaceId,
			name: string,
			input: T,
		) =>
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
		const shop = await make(Project, root, "Shop", { folder: ids.folder(join(folder, "shop")) });
		const cart = await make(SessionWorkspace, shop, "Fix cart", { model: null, location: null });
		const theirs = [{ project: shop, icon: "icon:pets", color: "pink" }];
		await server.host.root(
			async (ctx) => (await ctx.get(MyPreferences, { key: KEY })).set({ version: 1, value: theirs }, ctx),
			context,
			{ principal: me },
		);

		const row = `document.querySelector('[data-machine-place="${shop}"] [data-coding-fold]')`;
		const look = `(${row}?.querySelector("[data-project-look]")?.dataset.projectLook ?? "folder")`;
		const press = (name: string) => browser.click(`[role=dialog] [role=radio][aria-label="${name}"]`);
		await page.open(`/at/w/${root}?app=${CodingApp}&modal=edgardo.machines.project-look/${shop}`);
		await browser.wait(`document.querySelector("[data-look-preview]") !== null && ${row} !== null`);
		assert.equal(await browser.evaluate(look), "folder", "the owner's look is the owner's");
		await press("Rocket");
		await press("Teal");
		await browser.wait(`${look} === "rocket-launch"`);
		const kept = [{ project: shop, icon: "icon:rocket-launch", color: "teal" }];
		for (let tries = 0; tries < 50; tries++) {
			if ((await looksOf(server, page.as, (value) => JSON.stringify(value))) === JSON.stringify(kept)) break;
			await new Promise((done) => setTimeout(done, 100));
		}
		await browser.reload();
		await browser.wait(`${look} === "rocket-launch"`);
		assert.deepEqual(await looksOf(server, page.as, (value) => [...value]), kept);
		assert.deepEqual(await looksOf(server, me, (value) => [...value]), theirs);

		// The title names what shows while the sidebar is away: a session by its project's icon.
		const title = `document.querySelector("[data-title-bar-title]")`;
		await page.open(`/at/w/${cart}?app=${CodingApp}`);
		await browser.wait(`${row} !== null`);
		assert.equal(await browser.evaluate(`${title} === null`), true);
		await browser.click("[data-coding-rail-collapse]");
		await browser.wait(
			`${title}?.textContent.includes("Fix cart") && ${title}.querySelector('[data-project-look="rocket-launch"]') !== null`,
		);
		await browser.size(PHONE);
		await browser.wait(
			`${title}?.textContent.includes("Shop") && ${title}.querySelector('[data-project-look="rocket-launch"]')?.checkVisibility()`,
		);
		await browser.click("[data-coding-rail-open]");
		await browser.wait(`${row}?.querySelector("[data-project-look]")?.checkVisibility() === true`);
		// One for each page opened: Quiet look isn't there to declare the registry this plugin tells it by.
		assert.equal(browser.errors.length, 3, browser.errors.join("\n"));
	} finally {
		await page.close(context);
		await rm(folder, { recursive: true, force: true });
	}
});
