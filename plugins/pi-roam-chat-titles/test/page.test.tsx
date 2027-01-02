// Chat titles' settings in a page of a real browser, on a real server with the scripted models.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { DEFAULTS, type TitleSettings, TitlesKind } from "../contract.ts";
import { ScriptedProvider } from "./models/contract.ts";

async function open(settings: TitleSettings = DEFAULTS) {
	const page = await componentPage({});
	await page.make(ScriptedProvider, { name: "Scripted" });
	const thing = await page.make(TitlesKind, { name: "Chat titles", input: settings });
	page.render(<ThingPart part="Settings" thing={thing} workspace={page.team} />);
	return page;
}

it("says where the first message goes; a person picks a model or switches titles off", async () => {
	const page = await open();
	await page.screen.findByText(/first message of a new chat is sent to the model .* quota/);
	const standard = await page.screen.findByRole("switch", { name: /default model/ });
	await page.screen.findByText(/Each chat's own model/);
	await page.user.click(standard);
	const trigger = await waitFor(() => {
		const found = document.querySelector<HTMLElement>("[data-providers-model-trigger]");
		assert.ok(found !== null);
		return found;
	});
	await page.user.click(trigger);
	await page.user.click(await page.screen.findByRole("option", { name: /Namer 1/ }));
	await waitFor(() => assert.match(trigger.textContent ?? "", /Namer 1/));
	await page.user.click(await page.screen.findByRole("switch", { name: /Write a title/ }));
	await waitFor(() => assert.equal(page.screen.getAllByRole("switch").length, 1));
	await page.loaded();
});
