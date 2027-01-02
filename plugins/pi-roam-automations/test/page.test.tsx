// The page, its form, the sidebar's part and an agent's proposal, in a page of a real browser on a real server.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { RequestSheet, useRequest } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { type ComponentProps, useState } from "react";
import type { AutomationId, Draft } from "../own.ts";
import { AutomationsScreen, pageRoute, type Shown } from "../page.tsx";
import { ProposalForm } from "../proposal-form.tsx";
import { AUTOMATIONS_SECTION } from "../rail.tsx";
import {
	addAutomation,
	addDone,
	addRun,
	exactTarget,
	isArchived,
	makeProject,
	makeSession,
	propose,
	stored,
} from "./world.node.ts";

const open = () => componentPage({ as: "editor" });

/** The page with its address in its own state. */
function Screen({ workspace, start }: { readonly workspace: WorkspaceId; readonly start: Shown }) {
	const [value, set] = useState(start);
	return <AutomationsScreen route={{ value, inner: [], go: set, replace: set }} workspace={workspace} />;
}
const show = (page: ComponentPage, start: Shown = { kind: "list" }) =>
	page.render(<Screen start={start} workspace={page.team} />);
/** Presses the one button `name` once what the page still loads can't move it. */
const press = async (page: ComponentPage, name: string | RegExp) => {
	await page.screen.findByRole("button", { name });
	await page.loaded();
	await page.user.click(page.screen.getByRole("button", { name }));
};
const field = (page: ComponentPage, name: string) => page.screen.findByRole("textbox", { name });

const daily = (place: WorkspaceId): Draft => ({
	name: "Reviews",
	task: "Look at the reviews",
	when: { kind: "clock", time: "09:00", days: ["mon"], zone: "UTC" },
	target: { kind: "new", place, location: null, model: null },
	archive: true,
});

it("makes an automation from the form, saying what is missing and when it runs", async () => {
	const page = await open();
	const place = await makeProject(page.team, page.person);
	show(page);
	await press(page, "New automation");
	await press(page, "Create");
	await page.screen.findByText("Give it a name.");
	await page.user.type(await field(page, "Name"), "Reviews");
	await page.user.type(await field(page, "Task"), "Look at the reviews");
	await page.screen.findByText(/^Next: .* · .* · /);
	await press(page, "Fri");
	await press(page, "Create");
	await page.screen.findByText("Choose where its sessions go.");
	assert.deepEqual(await stored(page.person), []);
	await press(page, /^Project/);
	await page.user.click(await page.screen.findByText(/Webshop/));
	await press(page, "Create");
	await page.screen.findByRole("heading", { name: "Reviews" });
	const [made] = await stored(page.person);
	assert.equal(made!.when.kind === "clock" && made!.when.days.join(), "mon,tue,wed,thu");
	assert.deepEqual(made!.target, { kind: "new", place, location: null, model: null });
	assert.equal(made!.archive, true, "on at first");
	await page.screen.findByText("It hasn't run yet.");
});

it("pauses, resumes, changes and removes one, and keeps what an edit doesn't touch", async () => {
	const page = await open();
	const place = await makeProject(page.team, page.person);
	const automation = await addAutomation(page.person, daily(place));
	show(page, { kind: "one", automation });
	await press(page, "Pause");
	await page.screen.findByText("Paused");
	await press(page, "Resume");
	await page.screen.findByRole("button", { name: "Pause" });
	await press(page, "Edit");
	const name = await field(page, "Name");
	await page.user.clear(name);
	await page.user.type(name, "Mondays");
	await press(page, "Save");
	await page.screen.findByRole("heading", { name: "Mondays" });
	const { name: _name, ...rest } = daily(place);
	assert.deepEqual(await stored(page.person), [{ ...rest, name: "Mondays", paused: "", request: "" }]);
	await press(page, "Remove");
	await page.user.click(document.querySelector("[data-things-confirm-go]")!);
	await page.screen.findByText("No automations yet");
	assert.deepEqual(await stored(page.person), []);
});

it("keeps an automation's finished sessions when its switch is turned off", async () => {
	const page = await open();
	const place = await makeProject(page.team, page.person);
	const automation = await addAutomation(page.person, daily(place));
	show(page, { kind: "edit", automation });
	const archive = await page.screen.findByRole("switch", { name: /^Archive finished sessions/ });
	assert.equal(archive.getAttribute("aria-checked"), "true");
	await page.loaded();
	await page.user.click(archive);
	await press(page, "Save");
	await page.screen.findByText("Kept when its run is done");
	assert.equal((await stored(page.person))[0]!.archive, false);
});

it("keeps the result of a run whose session is archived, and restores that with one press", async () => {
	const page = await open();
	const place = await makeProject(page.team, page.person);
	const automation = await addAutomation(page.person, daily(place));
	const session = await makeSession(place, page.person, "Reviews");
	await addDone(automation, session, place, "archived");
	show(page, { kind: "one", automation });
	await page.screen.findByText("Its session is archived.");
	await page.screen.findByText("All sent.");
	assert.ok(page.screen.queryByRole("link", { name: "Open session" }) === null);
	await press(page, "Restore and open");
	await waitFor(async () => assert.equal(await isArchived(session), false));
	await waitFor(() => assert.ok(location.pathname.includes(session)));
});

it("says why a session was not archived", async () => {
	const page = await open();
	const place = await makeProject(page.team, page.person);
	const automation = await addAutomation(page.person, daily(place));
	await addDone(automation, await makeSession(place, page.person, "Reviews"), place, "left");
	show(page, { kind: "one", automation });
	await page.screen.findByText("Its session was not archived: it asks something.");
	await page.screen.findByRole("link", { name: "Open session" });
});

it("puts what failed or waits first on the page, and says how many in the sidebar", async () => {
	const page = await open();
	const place = await makeProject(page.team, page.person);
	const session = await makeSession(place, page.person, "Desk");
	const named = (name: string) => addAutomation(page.person, { ...daily(place), name });
	await named("Quiet");
	await addRun(await named("Broken"), session, "failed");
	await addRun(await named("Asks"), session, "waiting");
	show(page);
	await waitFor(() =>
		assert.deepEqual(
			[...document.querySelectorAll<HTMLElement>("[data-automation]")].map((row) => row.dataset.standing),
			["asks", "look", "next"],
		),
	);
	await page.screen.findByText("Last run failed: the model failed");
	await press(page, /^Asks/);
	const link = await page.screen.findByRole("link", { name: "Answer it" });
	assert.ok(link.getAttribute("href")?.includes(session));
	const Section = AUTOMATIONS_SECTION.component;
	page.render(<Section model={undefined as never} root={page.team} />);
	const row = await page.screen.findByRole("link", { name: "My automations, 2 need a look" });
	assert.equal(row.textContent, "My automations2");
	assert.match(row.getAttribute("href") ?? "", /\/w\/[^/]+\/t\//);
	// One line under it: what failed. What waits for an answer has failed at nothing.
	const line = await page.screen.findByRole("link", { name: "Broken: Last run failed: the model failed" });
	assert.equal(line.textContent, "Brokenfailed");
	assert.equal(document.querySelectorAll("[data-automation-failed]").length, 1);
	assert.ok(AUTOMATIONS_SECTION.order! < 20, "above the Secrets row");
});

it("wakes a session the person picks among theirs", async () => {
	const page = await open();
	const session = await makeSession(page.team, page.person, "Desk");
	show(page, { kind: "new" });
	await page.user.type(await field(page, "Name"), "Wake");
	await page.user.type(await field(page, "Task"), "Look");
	await press(page, "Every so often");
	await press(page, "A session I have");
	await press(page, /^Session/);
	await page.user.click(await page.screen.findByText(/^Desk/));
	await press(page, "Create");
	await page.screen.findByText("Wakes Desk");
	const [made] = await stored(page.person);
	assert.deepEqual(
		[made!.when, made!.target],
		[
			{ kind: "every", minutes: 60 },
			{ kind: "session", session },
		],
	);
});

/** The request's card as the Inbox shows it. */
function Asked({ request }: { readonly request: Parameters<typeof useRequest>[0] }) {
	return <RequestSheet requester="Planner" state={useRequest(request)} />;
}

it("makes a proposed automation the approver's with one press, and links to it", async () => {
	const page = await open();
	const place = await makeProject(page.team, page.person);
	const session = await makeSession(place, page.person, "Planner");
	const request = await propose(session, daily(place));
	page.render(<Asked request={request} />);
	await page.screen.findByText("Look at the reviews");
	await page.screen.findByText("Archived once its run is done");
	assert.deepEqual(await stored(page.person), []);
	await press(page, "Approve");
	await waitFor(async () => assert.deepEqual(await stored(page.person), [{ ...daily(place), paused: "", request }]));
	await page.screen.findByText("You already answered");
	// Its card in the chat, answered.
	const answered = {
		mine: { automation: "made" as AutomationId },
		status: "resolved",
		input: { draft: daily(place) },
	};
	page.render(<ProposalForm {...(answered as unknown as ComponentProps<typeof ProposalForm>)} />);
	const link = await page.screen.findByRole("link", { name: "Open it" });
	assert.match(link.getAttribute("href") ?? "", /\/w\/[^/]+\/t\/[^/]+/);
});

it("shows all of what a proposal would run before it is approved", async () => {
	const page = await open();
	const place = await makeProject(page.team, page.person);
	const session = await makeSession(place, page.person, "Planner");
	const task = `Look at the reviews.${"\n\nRead them well.".repeat(80)}\n\nThen \u202Esend\u202C them\u200B on.`;
	const { target, provider } = await exactTarget(place, page.person);
	page.render(<Asked request={await propose(session, { ...daily(place), task, target })} />);
	const shown = async (part: string, words: RegExp) =>
		waitFor(() => assert.match(document.querySelector(`[data-automation-${part}]`)?.textContent ?? "", words));
	await shown("works-in", /^\/.*automations-exact-\S+ on \S/);
	await shown("runs-on", new RegExp(`^faux-1 · ${provider} · thinking: high$`));
	await page.screen.findByText("Holds 3 characters you couldn't see: they are marked below.");
	assert.equal(document.querySelector("[data-automation-task]")?.textContent?.includes("on."), false);
	await press(page, new RegExp(`^Show the whole task \\(${task.length.toLocaleString("en")} characters\\)`));
	const whole = document.querySelector<HTMLElement>("[data-automation-task=all]")!;
	assert.ok(whole.textContent!.endsWith("Then U+202EsendU+202C themU+200B on."));
	assert.equal(whole.scrollHeight <= whole.clientHeight + 1 || getComputedStyle(whole).overflowY === "visible", true);
});

it("moves nothing in the form while it loads, or as the next runs come", async () => {
	const page = await open();
	const place = await makeProject(page.team, page.person);
	const automation = await addAutomation(page.person, daily(place));
	const tops = new Set<number>();
	let frame = 0;
	const watch = () => {
		const save = document.querySelector("[data-automation-save]");
		if (save !== null)
			tops.add(
				Math.round(save.getBoundingClientRect().top + (save.closest("[data-automations-page]")?.scrollTop ?? 0)),
			);
		frame = requestAnimationFrame(watch);
	};
	watch();
	show(page, { kind: "edit", automation });
	await page.screen.findByText(/^Next: /);
	await page.loaded();
	assert.equal(tops.size, 1, `the button stood at ${[...tops].join(", ")}`);
	await page.user.click(document.querySelector("[data-automation-day=fri]")!);
	await page.user.click(document.querySelector("[data-automation-day=mon]")!);
	await page.loaded();
	await page.screen.findByText(/^Next: Fri/);
	cancelAnimationFrame(frame);
	assert.equal(tops.size, 1, `the button stood at ${[...tops].join(", ")}`);
});

it("lets nobody approve before all it runs with is shown", async () => {
	const page = await open();
	const place = await makeProject(page.team, page.person);
	const session = await makeSession(place, page.person, "Planner");
	const { target } = await exactTarget(place, page.person);
	const request = await propose(session, { ...daily(place), target });
	// What the card calls and answers with is there already: only what it shows is still to come.
	const props = {
		input: { draft: { ...daily(place), target } },
		request,
		mine: undefined,
		canAnswer: true,
		refreshing: false,
		pending: false,
		failed: false,
		status: "open",
	} as unknown as ComponentProps<typeof ProposalForm>;
	const list = <Screen key="list" start={{ kind: "list" }} workspace={page.team} />;
	page.render(list);
	await page.screen.findByText("No automations yet");
	await page.loaded();
	page.frames.gate("pi.providers.session-models");
	page.render([list, <ProposalForm key="card" {...props} />]);
	const approve = await page.screen.findByRole("button", { name: "Approve" });
	const isOff = () => approve.hasAttribute("disabled") || approve.getAttribute("aria-disabled") === "true";
	await waitFor(() => assert.ok(page.frames.held().length > 0));
	assert.ok(document.querySelector("[data-automation-runs-on]") === null);
	assert.ok(isOff(), "its model isn't shown yet");
	page.frames.release();
	await page.screen.findByText(/^faux-1 · Exact/);
	await waitFor(() => assert.ok(!isOff()));
});

it("names a new empty folder as that", async () => {
	const page = await open();
	const place = await makeProject(page.team, page.person);
	const session = await makeSession(place, page.person, "Planner");
	const { scratch } = await exactTarget(place, page.person);
	page.render(<Asked request={await propose(session, { ...daily(place), target: scratch })} />);
	await page.screen.findByText(/^A new empty folder on \S/);
	await page.screen.findByText("None chosen: its runs would fail");
});

it("says what GitHub needs where the Pull requests plugin isn't there, and sets nothing", async () => {
	const page = await componentPage({ as: "owner" });
	show(page, { kind: "new" });
	await page.user.type(await field(page, "Name"), "Red checks");
	await page.user.type(await field(page, "Task"), "Find out why");
	await press(page, "On GitHub");
	await page.screen.findByText(/^This can't be set now: it needs the Pull requests plugin, 0\.5\.0 or newer/);
	assert.ok(page.screen.queryByRole("textbox", { name: "Repository" }) === null);
	await press(page, "Create");
	await page.screen.findByText("GitHub can't be used here now.");
	assert.deepEqual(await stored(page.person), []);
});

it("reads its own addresses back, and no others", () => {
	const automation = "a" as Extract<Shown, { kind: "one" }>["automation"];
	const reminder = "r" as Extract<Shown, { kind: "reminder" }>["reminder"];
	const all: Shown[] = [
		{ kind: "list" },
		{ kind: "new" },
		{ kind: "one", automation },
		{ kind: "edit", automation },
		{ kind: "new-reminder" },
		{ kind: "reminder", reminder },
	];
	for (const shown of all) assert.deepEqual(pageRoute.parse(pageRoute.format(shown))?.value, shown);
	for (const wrong of [["new", "x"], ["a", "x"], ["a", "edit", "x"], ["reminder"]])
		assert.equal(pageRoute.parse(wrong), undefined);
});
