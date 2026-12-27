// The line and the list in a page of a real browser, on a real server whose agents keep a list.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { SessionHere } from "@earendil-works/pi-roam/v1/web/coding";
import { waitFor } from "@testing-library/dom";
import { asks, sessionWith, works } from "./world.node.ts";

const STEPS = ["Read the code", "Fix the cart", "Run the tests"];
const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";
const state = () => document.querySelector("[data-checklist-line]")?.getAttribute("data-checklist-line");
const rows = () =>
	[...document.querySelectorAll("[data-checklist-step]")].map(
		(row) => `${row.getAttribute("data-checklist-step")} ${row.querySelector("[data-text]")?.textContent}`,
	);

/** The row above the message box, low on the page as in the chat: Pi's Share, with the line beside it. */
const show = (page: ComponentPage, session: SessionId) =>
	page.render(
		<div style={{ paddingBlockStart: "85vh" }}>
			<SessionHere session={session} />
		</div>,
	);
const open = async (page: ComponentPage) => {
	const name = /^Checklist: |^Lista de pasos: /;
	await page.screen.findByRole("button", { name });
	await page.loaded();
	await page.user.click(page.screen.getByRole("button", { name }));
	await waitFor(() => assert.ok(document.querySelector("[data-checklist]") !== null));
	await page.loaded();
};
/** Presses `find()` once the list stands still: it grows upwards, away from the message box. */
const press = async (page: ComponentPage, find: () => Element) => {
	await waitFor(find);
	await page.loaded();
	for (let last = -1; last !== find().getBoundingClientRect().top; ) {
		last = find().getBoundingClientRect().top;
		await new Promise((next) => requestAnimationFrame(() => requestAnimationFrame(next)));
	}
	await page.user.click(find());
};

it("spins only while the agent works, and says when it paused or waits for you", async () => {
	const page = await componentPage({ as: "editor" });
	const session = await sessionWith(
		page.team,
		page.person,
		[STEPS],
		[
			[
				{ id: 1, state: "done" },
				{ id: 2, state: "doing" },
			],
		],
	);
	show(page, session);
	await waitFor(() => assert.equal(text("[data-checklist-line]"), "1 of 3PausedFix the cart"));
	assert.equal(state(), "paused");
	await works(session, 1);
	await waitFor(() => assert.equal(text("[data-checklist-line]"), "1 of 3Fix the cart"));
	assert.equal(state(), "working");
	await asks(session);
	await waitFor(() => assert.equal(text("[data-checklist-line]"), "1 of 3Waiting for youFix the cart"));
	assert.equal(state(), "waiting");
	await open(page);
	assert.match(text('[data-checklist-step="doing"]'), /Fix the cartWaiting for you$/);
});

it("lets a person add, reword, move, tick off and remove steps, with the keyboard alone", async () => {
	const page = await componentPage({ as: "editor" });
	const session = await sessionWith(page.team, page.person, [STEPS]);
	show(page, session);
	const line = await page.screen.findByRole("button", { name: /^Checklist: / });
	await page.loaded();
	line.focus();
	await page.user.keyboard("{Enter}");
	(await page.screen.findByRole("textbox", { name: "Add a step" })).focus();
	await page.user.keyboard("Tell Leo{Enter}");
	await waitFor(() => assert.deepEqual(rows().at(-1), "todo Tell Leo"));
	const words = (name: string) => page.screen.getByRole("button", { name: new RegExp(`^[^“]*${name}`) });
	words("Tell Leo").focus();
	await page.user.keyboard("{Enter}");
	const field = await page.screen.findByRole("textbox", { name: "Step" });
	await waitFor(() => assert.ok(document.activeElement === field));
	await page.user.keyboard(" today");
	page.screen.getByRole("button", { name: "Move up" }).focus();
	await page.user.keyboard("{Enter}");
	await waitFor(() => assert.deepEqual(rows()[2], "todo undefined"));
	field.focus();
	await page.user.keyboard("{Enter}");
	await waitFor(() => assert.deepEqual(rows()[2], "todo Tell Leo today"));
	await waitFor(() => assert.ok(document.activeElement === words("Tell Leo today")));
	// Escape closes the row that is open, not the list, and leaves its words.
	await page.user.keyboard("{Enter}");
	await page.screen.findByRole("textbox", { name: "Step" });
	await page.user.keyboard("xyz{Escape}");
	await waitFor(() => assert.ok(page.screen.queryByRole("textbox", { name: "Step" }) === null));
	assert.deepEqual(rows()[2], "todo Tell Leo today");
	page.screen.getByRole("button", { name: "Tick off “Read the code”" }).focus();
	await page.user.keyboard("{Enter}");
	await waitFor(() => assert.deepEqual(rows()[0], "done Read the code"));
	const remove = () => page.screen.getByRole("button", { name: "Remove" });
	await press(page, () => words("Fix the cart"));
	await waitFor(remove);
	remove().dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 2 }));
	await page.loaded();
	assert.equal(rows().length, 4, "a double click on the words removes nothing");
	await press(page, remove);
	await waitFor(() => assert.deepEqual(rows(), ["done Read the code", "todo Tell Leo today", "todo Run the tests"]));
});

it("shows a viewer the list and nothing to change it with", async () => {
	const page = await componentPage({ as: "viewer" });
	const session = await sessionWith(page.team, null, [STEPS]);
	show(page, session);
	await open(page);
	assert.deepEqual(rows(), ["doing Read the code", "todo Fix the cart", "todo Run the tests"]);
	await page.screen.findByText(/You can look, not change/);
	assert.equal(document.querySelectorAll("[data-checklist] :is(button, input)").length, 0);
});

it("shows no line without a list, and one that is over at rest, with those before it", async () => {
	const page = await componentPage({ as: "editor" });
	const none = await sessionWith(page.team, page.person, []);
	show(page, none);
	await page.loaded();
	assert.equal(document.querySelectorAll("[data-checklist-line]").length, 0);
	const session = await sessionWith(
		page.team,
		page.person,
		[["Old work"], ["Same", "Same"]],
		[
			[
				{ id: 2, state: "done", note: "212 tests pass" },
				{ id: 3, state: "skipped", note: "not needed" },
			],
		],
	);
	show(page, session);
	await waitFor(() => assert.equal(text("[data-checklist-line]"), "1 of 1 done"));
	assert.equal(state(), "over");
	await open(page);
	assert.match(text('[data-checklist-step="done"]'), /Same212 tests pass$/);
	assert.match(text('[data-checklist-step="skipped"]'), /SameSkipped: not needed$/);
	await press(page, () => page.screen.getByText("Earlier lists"));
	await press(page, () => page.screen.getByText("Old work", { selector: "summary *" }));
	// Nothing runs on a list that was put away, whatever its steps say.
	await waitFor(() => assert.equal(rows().at(-1), "doing Old work"));
	assert.match(text("details details li"), /^Old workNot finished$/);
});

it("fits a phone, in Spanish, with room for a finger, and Back closes it", async () => {
	const page = await componentPage({
		as: "editor",
		language: "es",
		viewport: { width: 390, height: 844, phone: true },
	});
	const session = await sessionWith(page.team, page.person, [["Leer ".repeat(30).trim(), ...STEPS]]);
	show(page, session);
	await open(page);
	await page.user.click(page.screen.getByText("Fix the cart"));
	await page.screen.findByRole("button", { name: "Guardar" });
	assert.ok(document.documentElement.scrollWidth <= window.innerWidth, "nothing runs out of the side");
	for (const button of document.querySelectorAll("[data-checklist] button")) {
		const { height, width } = button.getBoundingClientRect();
		assert.ok(height >= 44 && width >= 44, `${button.textContent || button.ariaLabel}: ${width} by ${height}`);
	}
	history.back();
	await waitFor(() => assert.ok(document.querySelector("[data-checklist]") === null));
});
