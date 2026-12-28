// The form and the page of an automation that runs a command first.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import type { AutomationId } from "../own.ts";
import { AutomationsScreen, type Shown } from "../page.tsx";
import { checked, commandsOf } from "./command.node.ts";
import { makeProject } from "./world.node.ts";

function Screen({ workspace, start }: { readonly workspace: WorkspaceId; readonly start: Shown }) {
	const [value, set] = useState(start);
	return (
		<div data-shown={"automation" in value ? value.automation : ""}>
			<AutomationsScreen route={{ value, inner: [], go: set, replace: set }} workspace={workspace} />
		</div>
	);
}
const press = async (page: ComponentPage, name: string | RegExp) => {
	await page.screen.findByRole("button", { name });
	await page.loaded();
	await page.user.click(page.screen.getByRole("button", { name }));
};
const field = (page: ComponentPage, name: string) => page.screen.findByRole("textbox", { name });
const shown = () => document.querySelector("[data-shown]")?.getAttribute("data-shown") as AutomationId;
/** The form, filled in but for the command. */
async function form(page: ComponentPage) {
	await makeProject(page.team, page.person);
	page.render(<Screen start={{ kind: "new" }} workspace={page.team} />);
	await page.user.type(await field(page, "Name"), "Health");
	await page.user.type(await field(page, "Task"), "Find out why");
	await press(page, "Only when a command says so");
	await press(page, "Create");
	await page.screen.findByText("Choose where its sessions go.");
	await press(page, /^Project/);
	await page.user.click(await page.screen.findByText(/Webshop/));
}
const pick = async (page: ComponentPage, row: RegExp, name: string) => {
	await press(page, row);
	await page.user.click(await page.screen.findByRole("menuitemradio", { name }));
};
const tried = async (words: RegExp) =>
	waitFor(() => assert.match(document.querySelector("[data-automation-tried]")?.textContent ?? "", words));

it("sets one from the form, tried before, and says that its output may hold secrets", async () => {
	const page = await componentPage({ as: "editor" });
	await form(page);
	await page.screen.findByText(
		/^What it prints may hold secrets\. When the agent starts, the last lines go to its model/,
	);
	await press(page, "Create");
	await page.screen.findByText("Write the command.");
	await page.screen.findByText(/^For as long as that is so, every run starts the agent/);
	assert.equal((await page.screen.findByRole("button", { name: "Try the command" })).hasAttribute("disabled"), true);
	await page.user.type(await field(page, "Command"), "echo all good; exit 3");
	await press(page, "Try the command");
	await tried(/^It ran: exit code 3, after .*?seconds?\. This would start the agent\.Its outputall good$/);
	assert.deepEqual(await commandsOf(page.person), [], "a try sets nothing");
	await pick(page, /^Start it when/, "A text is in its output");
	assert.ok(document.querySelector("[data-automation-tried]") === null, "that was of what it was before");
	await press(page, "Create");
	await page.screen.findByText("Write the text to look for in its output.");
	await page.user.type(await field(page, "Text to look for"), "READY");
	await press(page, "Try the command");
	await tried(/This would start no agent/);
	await pick(page, /^Stopped after/, "5 minutes");
	await press(page, "Create");
	await page.screen.findByText("echo all good; exit 3");
	await page.screen.findByText("Starts the agent when its output has “READY” · Stopped after 5 minutes");
	const [made] = await commandsOf(page.person);
	assert.deepEqual(
		{ ...made, location: "" },
		{ line: "echo all good; exit 3", location: "", wakes: "shows", text: "READY", seconds: 300 },
	);
	await press(page, "Edit");
	assert.equal(((await field(page, "Command")) as HTMLTextAreaElement).value, "echo all good; exit 3");
	await press(page, "Save");
	await page.screen.findByRole("button", { name: "Check now" });
	assert.deepEqual(await commandsOf(page.person), [made], "saved again, it is what it was");
	await press(page, "Edit");
	await press(page, "Every time");
	await press(page, "Save");
	await page.screen.findByRole("button", { name: "Run now" });
	assert.deepEqual(await commandsOf(page.person), [null]);
});

it("says what an output that differs means, and compares one try with the next", async () => {
	const page = await componentPage({ as: "editor" });
	await form(page);
	await pick(page, /^Start it when/, "Its output differs from the last run's");
	await page.screen.findByText(/An output with a time or a counter in it differs every time/);
	await page.user.type(await field(page, "Command"), "cat /dev/null");
	await press(page, "Try the command");
	await tried(/Try it again to see.*It printed nothing/);
	await press(page, "Try the command");
	await tried(/The same output as in your last try/);
	await page.user.clear(await field(page, "Command"));
	await page.user.type(await field(page, "Command"), "echo $$");
	await press(page, "Try the command");
	await tried(/Try it again to see/);
	await press(page, "Try the command");
	await tried(/Another output than in your last try/);
});

it("counts quiet checks in one line of the history, with how the last one ended", async () => {
	const page = await componentPage({ as: "editor" });
	await form(page);
	await page.user.type(await field(page, "Command"), "true");
	await press(page, "Create");
	await page.screen.findByText("It hasn't run yet.");
	await checked(shown(), 0);
	await page.screen.findByText("1 quiet check");
	await page.screen.findByText("Its command: exit code 0, after 3 seconds");
	for (let more = 0; more < 11; more++) await checked(shown(), 0);
	await page.screen.findByText("12 quiet checks");
	await page.screen.findByText("The last one: exit code 0, after 3 seconds");
	await checked(shown(), null);
	await page.screen.findByText("Its command: stopped at its limit, after 3 seconds");
	await checked(shown(), 0);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-automation-run]").length, 3));
	for (let miss = 0; miss < 3; miss++) await checked(shown(), 0, "noFolder");
	await page.screen.findByText("Paused: its command could not be run 3 times in a row");
	assert.equal(page.screen.getAllByText("its command could not be run: the folder isn't there: /work").length, 3);
});

it("offers none for a single run or GitHub, and drops the one it had", async () => {
	const page = await componentPage({ as: "owner" });
	await form(page);
	await press(page, "Once");
	assert.ok(page.screen.queryByRole("button", { name: "Only when a command says so" }) === null);
	await press(page, "On GitHub");
	assert.ok(page.screen.queryByRole("button", { name: "Only when a command says so" }) === null);
	await press(page, "Every so often");
	await page.screen.findByRole("textbox", { name: "Command" });
});
