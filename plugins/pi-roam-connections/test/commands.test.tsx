// Connections in Cmd+K: the pages as commands, and what is connected.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT, withTicks } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor, within } from "@testing-library/dom";
import { BEARER } from "../added.ts";
import { ConnectionsKind, Mine } from "../contract.ts";
import type { ServiceId } from "../services.ts";

const added = (title: string) => ({
	service: `added-${title.toLowerCase()}` as ServiceId,
	title,
	url: `https://${title.toLowerCase()}.invalid/mcp`,
	from: "",
	signIn: "none" as const,
	header: BEARER,
});

/** Team's settings, with Diary the person's own and Wiki shared with Team. */
async function opened() {
	const page = await componentPage({ as: "editor" });
	const thing = await page.make(ConnectionsKind, { name: "Shared connections" });
	await page.host.root(async (ctx) => {
		await (await ctx.get(Mine, {})).add(added("Diary"), ctx);
		const held = withTicks(await ctx.get(ConnectionsKind.contract, { workspace: page.team, thing }), "edit");
		await held!.add(added("Wiki"), ctx);
	}, BACKGROUND_CONTEXT);
	page.show(await page.make(DocumentKind, { name: "Notes" }));
	await page.loaded();
	const menu = async (words: string) => {
		await page.user.keyboard(`{${MOD}>}k{/${MOD}}`);
		const dialog = await page.screen.findByRole("dialog");
		if (words) await page.user.type(within(dialog).getByRole("combobox"), words);
		return within(dialog);
	};
	return { page, thing, menu };
}
/** Pi opens Cmd+K on a Mac and Ctrl+K elsewhere. */
const MOD = /mac/i.test(navigator.platform) ? "Meta" : "Control";
const modal = () => new URL(location.href).searchParams.get("modal");

it("opens the person's own connections", async () => {
	const { menu, page } = await opened();
	await page.user.click(await (await menu("gmail")).findByRole("option", { name: "Connections" }));
	await waitFor(() => assert.equal(modal(), "pi.chrome.me/edgardo-connections"));
});

it("opens the page to add one", async () => {
	const { menu, page } = await opened();
	await page.user.click(await (await menu("add a conn")).findByRole("option", { name: "Add a connection" }));
	await waitFor(() => assert.equal(modal(), "pi.chrome.me/edgardo-connections/add"));
});

it("finds what is connected by name: the person's own and a place's, each with whose it is", async () => {
	const { menu, page, thing } = await opened();
	const shown = await menu("diary");
	assert.match((await shown.findByRole("option", { name: /^Diary/ })).textContent ?? "", /Only for you/);
	await page.user.keyboard("{Escape}");
	const wiki = await (await menu("wiki")).findByRole("option", { name: /^Wiki/ });
	assert.match(wiki.textContent ?? "", /in Team/);
	await page.user.click(wiki);
	await page.screen.findByRole("region", { name: "Shared with the team" });
	assert.ok(location.pathname.includes(thing));
});

it("lists all connections and opens the page of the one picked", async () => {
	const { menu, page } = await opened();
	await page.user.click(await (await menu("open a conn")).findByRole("option", { name: "Open a connection…" }));
	const list = within(await page.screen.findByRole("group", { name: "Only for you" }));
	within(await page.screen.findByRole("group", { name: "Shared with the team" })).getByRole("option", {
		name: "Wiki in Team",
	});
	await page.user.click(list.getByRole("option", { name: "Diary" }));
	await waitFor(() => assert.match(modal() ?? "", /^pi\.chrome\.me\/edgardo-connections\/service\/added-/));
});

it("lists the places that share connections", async () => {
	const { menu, page, thing } = await opened();
	await page.user.click(await (await menu("shared conn")).findByRole("option", { name: "Shared connections…" }));
	await page.user.click(await page.screen.findByRole("option", { name: /^Team/ }));
	await waitFor(() => assert.ok(location.pathname.includes(thing)));
});
