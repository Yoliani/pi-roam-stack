// The API page and the mark of a message sent with a key, in a page of a real browser on a real server: what an owner
// presses is what is stored, and a key's text is there once.
// roam-test: server test/page-server.ts

import assert from "node:assert/strict";
import { it } from "node:test";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { AppProps } from "@earendil-works/pi-roam/v1/web";
import type { EntryRendererProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor, within } from "@testing-library/dom";
import { ApiPage } from "../api-page.tsx";
import type { SentData } from "../own.ts";
import { SentBody } from "../sent-row.tsx";

// Cast: the page reads none of an app's props.
const PAGE = <ApiPage {...({} as AppProps)} />;

async function opened(as: "owner" | "editor" = "owner") {
	const page = await componentPage({ as, builtIns: ["things", "coding", "transcript", "preferences"] });
	const press = async (role: string, name: string | RegExp) => {
		await page.screen.findByRole(role, { name });
		await page.loaded();
		await page.user.click(page.screen.getByRole(role, { name }));
	};
	const calls = (method: string) =>
		page.calls.log.filter((call) => call.method === method).map(({ args }) => args[0] as Record<string, unknown>);
	return { page, press, calls };
}

it("is off at first, and turns each switch on its own", async () => {
	const { page, press, calls } = await opened();
	page.render(PAGE);
	const on = () => page.screen.getByRole("switch", { name: /Answer API requests/ });
	const outside = () => page.screen.getByRole("switch", { name: /from outside/ });
	await page.screen.findByText("No keys yet");
	assert.equal(on().getAttribute("aria-checked"), "false");
	assert.equal(outside().getAttribute("aria-checked"), "false");
	await press("switch", /Answer API requests/);
	await waitFor(() => assert.equal(on().getAttribute("aria-checked"), "true"));
	assert.equal(outside().getAttribute("aria-checked"), "false");
	assert.deepEqual(calls("turn"), [{ on: true }]);
	assert.deepEqual(calls("open"), []);
});

it("makes a key that only reads unless more is chosen, and shows its text once", async () => {
	const { page, press, calls } = await opened();
	page.render(PAGE);
	await press("button", /New key/);
	const make = await page.screen.findByRole("button", { name: "Make key" });
	assert.ok(make.hasAttribute("disabled"));
	assert.ok(page.screen.queryByText(/as good as access/) === null);
	await page.user.type(page.screen.getByRole("textbox", { name: /Name/ }), "Nightly");
	await press("button", "Make key");
	const shown = await waitFor(() => document.querySelector("[data-api-made]") ?? assert.fail("no key yet"));
	assert.match(shown.textContent ?? "", /^piapi_[0-9a-f]{16}_[\w-]{43}$/);
	page.screen.getByText(/The API is off/);
	const [made] = calls("make");
	const { expiresAt, ...limits } = made!;
	assert.deepEqual(limits, { name: "Nightly", send: false, start: false, projects: null });
	const days = (Number(expiresAt) - Date.now()) / 86_400_000;
	assert.ok(days > 89 && days <= 90, String(days));
	await press("button", "Done");
	await page.screen.findByText("Reads · all projects");
	await waitFor(() => assert.ok(!document.body.innerHTML.includes("piapi_")));
});

it("warns before a key may act, and limits it to the projects picked", async () => {
	const { page, press, calls } = await opened();
	const by = { kind: "person", person: page.person } as const;
	const make = (name: string) =>
		page.things.makeWorkspace({ kind: Project.name, workspace: page.team, name, input: { folder: "/tmp" }, by });
	const webshop = await make("Webshop");
	await make("Payroll");
	page.render(PAGE);
	await press("button", /New key/);
	await page.user.type(await page.screen.findByRole("textbox", { name: /Name/ }), "Deploys");
	await press("checkbox", "Start sessions");
	await page.screen.findByText(/as good as access to your machines/);
	await press("combobox", /Projects/);
	await press("option", "Only some");
	await page.screen.findByRole("checkbox", { name: "Payroll" });
	assert.ok(page.screen.getByRole("button", { name: "Make key" }).hasAttribute("disabled"));
	await press("checkbox", "Webshop");
	await press("button", "Make key");
	await page.screen.findByRole("button", { name: "Done" });
	const [made] = calls("make");
	assert.deepEqual([made!.start, made!.send, made!.projects], [true, false, [webshop]]);
	await press("button", "Done");
	await press("button", /Deploys/);
	const sheet = within(await page.screen.findByRole("dialog"));
	await sheet.findByText("Webshop");
	assert.ok(sheet.queryByText("Payroll") === null);
});

it("revokes a key after asking, then takes it off the list", async () => {
	const { page, press, calls } = await opened();
	page.render(PAGE);
	await press("button", /New key/);
	await page.user.type(await page.screen.findByRole("textbox", { name: /Name/ }), "Old laptop");
	await press("button", "Make key");
	await press("button", "Done");
	await press("button", /Old laptop/);
	await press("button", /^Revoke…/);
	await page.screen.findByText("Revoke “Old laptop”?");
	assert.deepEqual(calls("revoke"), []);
	await press("button", "Revoke");
	await page.screen.findByText("Revoked keys");
	await press("button", "Remove from the list");
	await waitFor(() => assert.ok(page.screen.queryByText("Revoked keys") === null));
	await page.screen.findByText("No keys yet");
});

it("shows nothing of it to anyone but an owner", async () => {
	const { page } = await opened("editor");
	page.render(PAGE);
	await page.loaded();
	assert.ok(page.screen.queryByRole("switch") === null);
	assert.ok(page.screen.queryByRole("button", { name: /New key/ }) === null);
});

it("says which key a message came with, and keeps its words as sent", async () => {
	const { page } = await opened();
	const data: SentData = { message: "m", key: "Nightly", person: "Ann", text: "<b>Two</b>\nlines" };
	// Cast: the body reads the entry's data alone.
	page.render(<SentBody {...({ entry: { data } } as unknown as EntryRendererProps<SentData>)} />);
	await page.screen.findByText("Sent with the API key “Nightly”");
	assert.equal(document.querySelector("[data-api-sent] p")?.textContent, data.text);
	await page.setLanguage("es");
	await page.screen.findByText("Enviado con la clave de API «Nightly»");
});
