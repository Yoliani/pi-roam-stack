// The ring's place and the title bar's button, in the whole app: which of the two is there depends on the page's own frame
// and on other plugins', which a component's page doesn't have.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { DESKTOP, openPage, owner, PHONE, person } from "@earendil-works/pi-roam/v1/testing";
import { fakeClis } from "./fake-clis.ts";

const HERE = resolve(import.meta.dirname, "..");
const RING = `[...document.querySelectorAll("[data-usage-ring]")].filter((each) => each.checkVisibility()).length`;
const BUTTON = `document.querySelectorAll("[data-usage-button]").length`;
const PERCENT = `document.querySelector("[data-usage-ring]").textContent`;
const CODING = `/?app=${CodingApp}`;

type Opened = Awaited<ReturnType<typeof openPage>>;

/** The app with this plugin, stand-in CLIs, and `beside`: other plugins' page code by name. */
async function app(
	run: (page: Opened) => Promise<void>,
	beside: Readonly<Record<string, string>> = {},
	as: Parameters<typeof openPage>[0]["as"] = owner,
) {
	const folder = await mkdtemp(join(tmpdir(), "usage-foot-"));
	const path = process.env.PATH;
	try {
		process.env.PATH = [await fakeClis(join(folder, "bin")), path].join(delimiter);
		const usage = join(folder, "pi-roam-usage");
		await cp(HERE, usage, { recursive: true, filter: (from) => !/\/(node_modules|test|\.git)$/.test(from) });
		const plugins = [usage];
		for (const [name, code] of Object.entries(beside)) {
			const at = join(folder, name);
			await mkdir(at);
			await writeFile(
				join(at, "plugin.json"),
				JSON.stringify({ name, version: "0.0.1", title: name, description: "A test's." }),
			);
			await writeFile(join(at, "web.tsx"), code);
			plugins.push(at);
		}
		const page = await openPage({ plugins, as, viewport: DESKTOP, ownServer: "its PATH is the case's" }, context);
		try {
			await run(page);
		} finally {
			await page.close(context);
		}
	} finally {
		process.env.PATH = path;
		await rm(folder, { recursive: true, force: true });
	}
}

it("stands first in the sidebar's foot, open and collapsed, and in a phone's drawer; elsewhere the title bar has the button", () =>
	app(async ({ browser, open }) => {
		const first = `document.querySelector("[data-coding-rail-foot]:has([data-usage-ring])")?.firstElementChild.querySelector("[data-usage-ring]") != null`;
		await open(CODING);
		await browser.wait(`${RING} === 1 && ${first}`);
		await browser.wait(`${PERCENT} === "8%"`);
		await browser.click("[data-coding-rail-collapse]");
		await browser.wait(
			`document.querySelector("[data-coding-sidebar][data-collapsed]") && ${RING} === 1 && ${first}`,
		);
		assert.equal(await browser.evaluate(BUTTON), 0);
		// The collapsed rail has room for the ring alone.
		assert.equal(await browser.evaluate(PERCENT), "");
		await browser.click("[data-coding-rail-collapse]");
		await browser.wait(
			`!document.querySelector("[data-coding-sidebar][data-collapsed]") && ${RING} === 1 && ${first}`,
		);
		await open("/");
		await browser.wait(`${BUTTON} === 1 && ${RING} === 0`);
		await browser.size(PHONE);
		await open(CODING);
		await browser.click("[data-coding-rail-open]");
		await browser.wait(`${RING} === 1`);
		assert.equal(await browser.evaluate(BUTTON), 0);
		// The drawer slides in: a press before it stands would miss.
		const place = () =>
			browser.evaluate<number>(`document.querySelector("[data-usage-ring]").getBoundingClientRect().x`);
		for (let before = Number.NaN, now = await place(); now !== before; now = await place()) {
			before = now;
			await new Promise((done) => setTimeout(done, 100));
		}
		await browser.click("[data-usage-ring]");
		await browser.wait(`document.querySelectorAll("[data-usage-panel] [data-usage-limit]").length === 9`);
		assert.deepEqual(browser.errors, []);
	}));

it("leaves the way in to the title bar where another plugin's foot has no place for the ring", () =>
	app(
		async ({ browser, open }) => {
			await open(CODING);
			await browser.wait(`document.querySelector("[data-other-foot]") !== null && ${BUTTON} === 1`);
			assert.equal(await browser.evaluate(RING), 0);
		},
		{
			"acme.foot": `import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { RailFootView } from "@earendil-works/pi-roam/v1/web/coding";
export default defineFacet((_host, self) =>
	self.contribute(Components, [componentOf(RailFootView, () => <p data-other-foot="">Mine</p>, { replaces: true })]));`,
		},
	));

it("shows neither to a reader who is not the owner", () =>
	app(
		async ({ browser, open }) => {
			await open(CODING);
			await browser.wait(`document.querySelector("[data-coding-rail-foot]") !== null`);
			await new Promise((done) => setTimeout(done, 1_500));
			assert.deepEqual(await browser.evaluate(`[${RING}, ${BUTTON}]`), [0, 0]);
		},
		{},
		async (server, ctx) => {
			const pi = await server.host.root(async (at) => (await at.get(Things, {})).pi({}, at), ctx);
			return person(server, { name: "Leo", in: [pi], role: "admin" }, ctx);
		},
	));
