// The reminders on the page: the form, what is due and what is to come, the sidebar's row and an agent's card, in a page
// of a real browser on a real server.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { RequestSheet, useRequest } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { AutomationsScreen, type Shown } from "../page.tsx";
import { AUTOMATIONS_SECTION } from "../rail.tsx";
import type { ReminderDraft } from "../reminder.ts";
import { readyTimes } from "../reminder-form.tsx";
import {
	addAutomation,
	addReminder,
	archive,
	makeProject,
	makeSession,
	proposeReminder,
	reminders,
} from "./world.node.ts";

const HOUR = 60 * 60_000;
const open = () => componentPage({ as: "editor" });
function Screen({ page, start }: { readonly page: ComponentPage; readonly start: Shown }) {
	const [value, set] = useState(start);
	return <AutomationsScreen route={{ value, inner: [], go: set, replace: set }} workspace={page.team} />;
}
const show = (page: ComponentPage, start: Shown = { kind: "list" }) =>
	page.render(<Screen page={page} start={start} />);
const press = async (page: ComponentPage, name: string | RegExp) => {
	await page.screen.findByRole("button", { name });
	await page.loaded();
	await page.user.click(page.screen.getByRole("button", { name }));
};
const words = (page: ComponentPage) => page.screen.findByRole("textbox", { name: "Remind me to" });
const MONDAYS: ReminderDraft["when"] = { kind: "clock", time: "09:00", days: ["mon"], zone: "UTC" };
const text = (selector: string) => document.querySelector(selector)?.textContent ?? "";

it("sets one with its words and Enter, at a ready time", async () => {
	const page = await open();
	show(page);
	await press(page, "New reminder");
	const field = await words(page);
	await waitFor(() => assert.ok(document.activeElement === field));
	await press(page, "Set reminder");
	await page.screen.findByText("Say what to remind you of.");
	await page.user.type(field, "Call the bank");
	await press(page, "In 1 hour");
	await page.user.click(field);
	await page.user.keyboard("{Enter}");
	await page.screen.findByRole("heading", { name: "Reminders" });
	await page.screen.findByText("No automations yet");
	const [made] = await reminders(page.person);
	assert.equal(made!.text, "Call the bank");
	assert.ok(made!.at >= Date.now() + HOUR - 60_000 && made!.at <= Date.now() + HOUR + 60_000);
});

it("sets a repeating one, changes it, and removes it", async () => {
	const page = await open();
	show(page, { kind: "new-reminder" });
	await page.user.type(await words(page), "Water the plants");
	await press(page, "Repeating");
	for (const day of ["Tue", "Wed", "Thu", "Fri"]) await press(page, day);
	await press(page, "Set reminder");
	await press(page, /^Water the plants/);
	const [made] = await reminders(page.person);
	assert.deepEqual(made!.when.kind === "clock" && made!.when.days, ["mon"]);
	const field = await words(page);
	await page.user.type(field, " and herbs");
	await press(page, "Save");
	await press(page, /^Water the plants and herbs/);
	assert.deepEqual((await reminders(page.person))[0]!.at, made!.at, "its time is as it was");
	await press(page, "Remove");
	await page.user.click(document.querySelector("[data-things-confirm-go]")!);
	await page.screen.findByText("No automations yet");
	assert.deepEqual(await reminders(page.person), []);
});

it("puts what is due at the top, apart from the automations, and takes Done and both snoozes", async () => {
	const page = await open();
	const place = await makeProject(page.team, page.person);
	await addAutomation(page.person, {
		name: "Reviews",
		task: "Look",
		when: MONDAYS,
		target: { kind: "new", place, location: null, model: null },
		archive: true,
	});
	await addReminder(page.person, { text: "To come", when: MONDAYS });
	for (const [each, name] of ["First", "Second", "Third"].entries())
		await addReminder(page.person, { text: name, when: MONDAYS }, { ago: (3 - each) * HOUR });
	show(page);
	await page.screen.findByText("Second");
	const order = [...document.querySelectorAll("[data-reminder], [data-automation]")].map((row) => row.textContent);
	assert.deepEqual(
		order.map((row) => row?.match(/^(First|Second|Third|Reviews|To come)/)?.[0]),
		["First", "Second", "Third", "Reviews", "To come"],
	);
	const due = () => page.screen.queryAllByRole("button", { name: "Done" }).length;
	const act = async (name: string) => {
		await page.loaded();
		const before = due();
		await page.user.click(page.screen.getAllByRole("button", { name })[0]!);
		await waitFor(() => assert.equal(due(), before - 1));
	};
	await act("Done");
	await act("In 1 hour");
	await act("Tomorrow");
	const left = await reminders(page.person);
	assert.deepEqual(left.map((row) => row.text).sort(), ["Second", "Third", "To come"]);
	const at = (name: string) => left.find((row) => row.text === name)!.at;
	assert.ok(Math.abs(at("Second") - Date.now() - HOUR) < 60_000);
	assert.equal(new Date(at("Third")).getHours(), 9);
	assert.equal(page.screen.getAllByText(/, put off from /).length, 2);
});

it("shows an agent's words as plain text, what they hide marked, with a way to its session", async () => {
	const page = await open();
	const session = await makeSession(page.team, page.person, "Bank matters");
	await addReminder(page.person, { text: "**Call** <b>the</b> \u202Ebank", when: MONDAYS }, { ago: HOUR, session });
	show(page);
	const link = await page.screen.findByRole("link", { name: "Open session: Bank matters" });
	assert.ok(link.getAttribute("href")?.includes(session));
	assert.ok(text("[data-reminder]").startsWith("**Call** <b>the</b> U+202Ebank"));
	await archive(session, page.team);
	// Opened anew.
	page.render(<Screen key="again" page={page} start={{ kind: "list" }} />);
	await page.screen.findByText("The session it was set in is archived");
	assert.ok(page.screen.queryByRole("link", { name: /^Open session/ }) === null);
	await press(page, "Done");
	await waitFor(async () => assert.deepEqual(await reminders(page.person), []));
});

it("says in the sidebar what is due and how many, without taking the focus", async () => {
	const page = await open();
	const Section = AUTOMATIONS_SECTION.component;
	page.render(
		<>
			<input aria-label="Typing" />
			<Section model={undefined as never} root={page.team} />
		</>,
	);
	await page.screen.findByRole("link", { name: "My automations" });
	assert.ok(document.querySelector("[data-reminders-due]") === null);
	const typing = page.screen.getByRole("textbox", { name: "Typing" });
	await page.user.type(typing, "Hel");
	await addReminder(page.person, { text: "Call the bank", when: MONDAYS }, { ago: 2 * HOUR });
	const one = await page.screen.findByRole("link", { name: "Reminder due: Call the bank" });
	// One needs no count, and says since when.
	assert.match(one.textContent ?? "", /^Call the bankdue \S.*$/);
	assert.ok(!one.textContent?.endsWith("1"));
	await addReminder(page.person, { text: "Water the plants", when: MONDAYS }, { ago: HOUR });
	const row = await page.screen.findByRole("link", { name: "2 reminders due, first: Call the bank" });
	assert.match(row.textContent ?? "", /^Call the bankdue .+2$/);
	assert.ok(document.activeElement === typing);
	assert.match(row.getAttribute("href") ?? "", /\/w\/[^/]+\/t\//);
});

function Asked({ request }: { readonly request: Parameters<typeof useRequest>[0] }) {
	return <RequestSheet requester="Planner" state={useRequest(request)} />;
}

it("makes a proposed reminder its reader's with one press", async () => {
	const page = await open();
	const session = await makeSession(page.team, page.person, "Planner");
	const request = await proposeReminder(session, { text: "Call the \u200Bbank", when: MONDAYS });
	page.render(<Asked request={request} />);
	await waitFor(() => assert.equal(text("[data-reminder-text]"), "Call the U+200Bbank"));
	assert.deepEqual(await reminders(page.person), []);
	await press(page, "Set reminder");
	await page.screen.findByText("You already answered");
	const [made] = await reminders(page.person);
	assert.deepEqual([made!.when, made!.session], [MONDAYS, session]);
});

it("offers ready times that are ahead, each once", () => {
	const at = (day: number, hour: number, minute = 0) => new Date(2027, 0, day, hour, minute).getTime();
	const names = (now: number) => readyTimes(now).map(([name]) => name);
	// 2027-01-04 is a Monday.
	assert.deepEqual(readyTimes(at(6, 10, 30)), [
		["hour", at(6, 11, 30)],
		["evening", at(6, 19)],
		["tomorrow", at(7, 9)],
		["monday", at(11, 9)],
	]);
	assert.deepEqual(names(at(6, 18)), ["hour", "tomorrow", "monday"]);
	assert.deepEqual(names(at(10, 10)), ["hour", "evening", "tomorrow"], "Sunday: Monday is tomorrow");
	assert.deepEqual(readyTimes(at(4, 8)).at(-1), ["monday", at(11, 9)], "Monday: the next one");
});
