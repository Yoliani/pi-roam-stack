// Where Pi says that a reminder is due, in the whole app: its row in the sidebar, a bell in the collapsed one, and one in
// the title bar while neither is in sight. A component's page has no such frame.
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, epochNow, type SessionId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { DESKTOP, openPage, owner, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { ReminderStore } from "../reminder-store.ts";
import { pluginCopy } from "./pi.ts";

const CODING = `/?app=${CodingApp}`;
/** How many of `selector` are in sight. */
const seen = (selector: string) =>
	`[...document.querySelectorAll('${selector}')].filter((each) => each.checkVisibility()).length`;
const ROW = seen("[data-reminders-due]");
const IN_RAIL = seen('[data-coding-compact-top] [data-reminders-bell="inline-end"]');
const IN_BAR = seen('[data-title-bar] [data-reminders-bell="bottom"]');

it("shows in one place at a time: the open sidebar, the collapsed one, or the title bar", async () => {
	const plugin = await pluginCopy();
	const page = await openPage(
		{ plugins: [plugin], as: owner, viewport: DESKTOP, ownServer: "its reminders are the case's" },
		context,
	);
	try {
		const { browser, server, as } = page;
		const now = async (row: number, rail: number, bar: number) => {
			await browser.wait(`${ROW} === ${row} && ${IN_RAIL} === ${rail} && ${IN_BAR} === ${bar}`);
			// It stays so: the title bar's comes a moment later than the others.
			await new Promise((done) => setTimeout(done, 700));
			assert.deepEqual(await browser.evaluate(`[${ROW}, ${IN_RAIL}, ${IN_BAR}]`), [row, rail, bar]);
		};
		await page.open(CODING);
		await browser.wait(`document.querySelector("[data-automations]") !== null`);
		await now(0, 0, 0);
		const past = new Date(Date.now() - 60 * 60_000).toISOString();
		for (const text of ["Call the bank", "Water the plants"])
			await server.host.root(
				async (ctx) =>
					(await ctx.get(ReminderStore, {})).add(
						{
							person: as.person,
							session: "" as SessionId,
							text,
							when: { kind: "once", day: past.slice(0, 10), time: past.slice(11, 16), zone: "UTC" },
							request: text,
							now: epochNow(),
						},
						ctx,
					),
				context,
			);
		await now(1, 0, 0);
		await browser.click("[data-coding-rail-collapse]");
		await now(0, 1, 0);
		assert.equal(await browser.evaluate(`document.querySelector("[data-reminders-bell]").textContent`), "2");
		await page.open("/");
		await now(0, 0, 1);
		await page.open(CODING);
		await now(0, 1, 0);
		await browser.click("[data-coding-rail-collapse]");
		await now(1, 0, 0);
		await browser.size(PHONE);
		await page.open(CODING);
		await now(0, 0, 1);
		await browser.click("[data-coding-rail-open]");
		await now(1, 0, 0);
	} finally {
		await page.close(context);
		await rm(join(plugin, ".."), { recursive: true, force: true });
	}
});
