// Pictures of the API page on a throwaway Pi with a scripted model: `npm run shots -- [folder]`. Desktop and phone,
// light and dark, English and Spanish. Every name in them is made up.

import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	epochNow,
	LocaleChoice,
	Person,
	type Reference,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import {
	DESKTOP,
	ids,
	openPage,
	owner,
	PHONE,
	TEST_MODEL_PROVIDER,
	testModelProvider,
} from "@earendil-works/pi-roam/v1/testing";
import { API_PATH, ApiSettings, type NewKey } from "../own.ts";
import { pluginCopy } from "./pi.ts";

const folder = resolve(process.argv[2] ?? "/tmp/pi-roam-api");
await mkdir(folder, { recursive: true });
const copies = await mkdtemp(join(tmpdir(), "api-shots-"));
const page = await openPage(
	{
		plugins: [TEST_MODEL_PROVIDER, await pluginCopy(copies)],
		as: owner,
		viewport: DESKTOP,
		colorScheme: "dark",
		allowWarnings: "pictures only",
	},
	context,
);
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
try {
	const { server, browser } = page;
	const shot = async (name: string) => {
		await wait(900);
		await browser.screenshot(join(folder, `${name}.png`));
	};
	const as = { principal: { ...page.as, name: "Ann" } };
	const root = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const provider = await testModelProvider(
		server,
		{ workspace: root, by: page.as, name: "Quick", script: ["All 214 tests pass. The build is ready to ship."] },
		context,
	);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	const project = (name: string): Promise<WorkspaceId> =>
		server.host.root(async (ctx) => {
			const by = { kind: "person", person: page.as.person } as const;
			const made = { workspace: root, name, input: { folder: ids.folder(copies), model }, by };
			return (await makeWorkspace(await ctx.get(Things, {}), Project, made, ctx)).workspace;
		}, context);
	const webshop = await project("Webshop");
	await project("Payroll");
	await project("Weekly notes");
	await server.host.root(
		async (ctx) => {
			const person = await ctx.get(Person, { person: page.as.person });
			await withTicks(person, "rename")!.renamePerson({ name: "Ann" }, ctx);
		},
		context,
		as,
	);
	const settings = <T>(act: (it: Reference<typeof ApiSettings>, ctx: Context) => Promise<T>) =>
		server.host.root(async (ctx) => act(await ctx.get(ApiSettings, {}), ctx), context, as);
	const open = async () => {
		await page.open(await address());
		await browser.wait(`document.querySelector("[data-api-page]") !== null`);
	};
	/** The page's address as Pi's settings link to it. */
	const address = async () => {
		await page.open(`/w/${root}/settings`);
		await browser.wait(`document.querySelector("[data-api-row] a, a[data-api-row]") !== null`);
		return (
			(await browser.evaluate(
				`document.querySelector("[data-api-row] a, a[data-api-row]").getAttribute("href")`,
			)) as string
		).toString();
	};
	await open();
	await shot("empty-dark");
	const made: NewKey = { name: "", send: false, start: false, projects: null, expiresAt: null };
	const day = 86_400_000;
	const old = await settings((it, ctx) => it.make({ ...made, name: "Old laptop" }, ctx));
	await settings((it, ctx) => it.revoke({ id: old.id }, ctx));
	await settings((it, ctx) =>
		it.make({ ...made, name: "Status board", expiresAt: (epochNow() + 90 * day) as EpochMs }, ctx),
	);
	const nightly = await settings((it, ctx) =>
		it.make({ ...made, name: "Nightly checks", send: true, start: true, projects: [webshop] }, ctx),
	);
	await settings((it, ctx) => it.turn({ on: true }, ctx));
	const answer = await fetch(`http://127.0.0.1:${server.port}${API_PATH}/sessions`, {
		method: "POST",
		headers: { authorization: `Bearer ${nightly.key}`, "idempotency-key": "shots-0001" },
		body: JSON.stringify({
			project: webshop,
			name: "Nightly run",
			message: "Run the tests and tell me if we can ship.",
		}),
	});
	const { session } = (await answer.json()) as { session: string };
	await browser.wait(`document.querySelectorAll("[data-api-key]").length === 3`);
	const press = (selector: string) => browser.click(selector);
	const both = async (name: string) => {
		await shot(`${name}-dark`);
		await browser.colorScheme("light");
		await shot(`${name}-light`);
		await browser.colorScheme("dark");
	};
	const tour = async (name: string) => {
		await both(`${name}-page`);
		await press("[data-api-new]");
		await browser.wait(`document.querySelector("[data-api-form]") !== null`);
		await both(`${name}-form`);
		await browser.evaluate(`document.querySelector("[data-api-start]").click()`);
		await browser.wait(`document.querySelector("[data-api-danger]") !== null`);
		await both(`${name}-form-danger`);
		await browser.type("[data-api-name] input, input[data-api-name]", "Deploys");
		await browser.evaluate(`document.querySelector("[data-api-make]").scrollIntoView()`);
		await shot(`${name}-form-end-dark`);
		await press("[data-api-make]");
		await browser.wait(`document.querySelector("[data-api-made]") !== null`);
		await both(`${name}-made`);
		await press("[data-api-done]");
		await browser.wait(`document.querySelector("[data-api-made]") === null`);
		await browser.evaluate(`[...document.querySelectorAll("[data-api-key]")]
			.find((row) => row.textContent.includes("Nightly")).closest("[data-api-key]").setAttribute("id", "nightly")`);
		await press("#nightly");
		await browser.wait(`document.querySelector("[data-api-revoke]") !== null`);
		await both(`${name}-key`);
		await press("[data-api-revoke]");
		await shot(`${name}-revoke-dark`);
		await browser.escape();
		await wait(600);
		await browser.escape();
		await wait(600);
	};
	const speak = (locale: string | null) =>
		server.host.root(async (ctx) => (await ctx.get(LocaleChoice, {})).choose(locale, ctx), context, as);
	await tour("desktop");
	await browser.size(PHONE);
	await wait(500);
	await tour("phone");
	await speak("es");
	await settings((it, ctx) => it.open({ outside: true }, ctx));
	await browser.wait(`document.querySelector("[data-api-outside-danger]") !== null`);
	await tour("phone-es");
	await browser.size(DESKTOP);
	await wait(500);
	await tour("desktop-es");
	await speak("en");
	await browser.size(PHONE);
	await page.open(`/at/w/${session}`);
	await browser.wait(`document.querySelector("[data-api-sent]") !== null`);
	await wait(1_500);
	await both("phone-session");
	await browser.size(DESKTOP);
	await both("desktop-session");
	await page.open(`/w/${root}/settings`);
	await browser.wait(`document.querySelector("[data-api-row]") !== null`);
	await wait(1_500);
	await browser.evaluate(`document.querySelector("[data-api-row]").scrollIntoView({ block: "center" })`);
	await shot("settings-row-dark");
	console.log(`pictures in ${folder}`, page.browser.errors);
} finally {
	await page.close(context);
	await rm(copies, { recursive: true, force: true });
}
