// The window before archiving, the page with the rule and the history, the sidebar's part and an agent's proposal, in a
// page of a real browser on a real server.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { defineFacet, plugin, type RequestId, type SessionId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import {
	homePath,
	PageView,
	RequestSheet,
	type Target,
	useHostedRoute,
	usePageView,
	useRegistry,
	useRequest,
} from "@earendil-works/pi-roam/v1/web";
import { closeModalRoute, useModalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import type { ComponentProps } from "react";
import { ArchiveSheet } from "../archive-sheet.tsx";
import { TidyScreen } from "../page.tsx";
import { isArchived, makeProject, makeSession, propose, ruleOf, snooze } from "./world.node.ts";

/** The Machines sidebar's registries, which the plugin knows by their names alone; `has`: its lists have the archived. */
const sidebar = (has: boolean) => {
	const { registry } = plugin("edgardo.machines");
	return {
		name: "edgardo.machines",
		facet: defineFacet((host) => {
			for (const name of ["machine-actions", "section-actions"])
				host.serve(registry<readonly Item[], readonly Item[]>(name, { version: 1 }), {
					compose: (table) => [...table].flatMap(({ value }) => value),
				});
			host.serve(registry<boolean, boolean>("has-archived", { version: 1 }), { compose: () => has });
		}),
	};
};
type Item = {
	readonly id: string;
	readonly run: (at: { sessions: SessionId[] }, links: { open: (to: Target) => void }) => void;
};
const SectionActions = plugin("edgardo.machines").registry<readonly Item[], readonly Item[]>("section-actions", {
	version: 1,
});
let items: readonly Item[] = [];
/** Reads the items as that sidebar's menus do. */
function Menus() {
	items = useRegistry(SectionActions) ?? [];
	return null;
}
const machines = sidebar(false);

const open = () => componentPage({ as: "editor", facets: [machines] });
type Route = ComponentProps<typeof ArchiveSheet>["route"];
const at = (value: Route["value"]) =>
	({ value, inner: [], go: () => undefined, replace: () => undefined }) as unknown as Route;

const press = async (page: ComponentPage, name: string | RegExp) => {
	await page.screen.findByRole("button", { name });
	await page.loaded();
	await page.user.click(page.screen.getByRole("button", { name }));
};
const box = (name: RegExp) => (page: ComponentPage) => page.screen.findByRole("checkbox", { name });
const isOn = (element: HTMLElement) => element.getAttribute("aria-checked") === "true";
const group = (name: string) => document.querySelector(`[data-tidy-group="${name}"]`)?.textContent ?? "";

it("shows which are offered and why others aren't, archives those ticked, and undoes exactly those", async () => {
	const page = await open();
	const place = await makeProject(page.team, page.person, "Webshop");
	const make = (name: string, days: number, state?: Parameters<typeof makeSession>[4]) =>
		makeSession(place, page.person, name, days, state);
	const [cart, old, pinned, unseen, failed, busy, fresh] = [
		await make("Fix the cart", 3),
		await make("Old notes", 40),
		await make("Design", 3, "pinned"),
		await make("Read me", 3, "unseen"),
		await make("Broken", 3, "failed"),
		await make("Busy", 3, "working"),
		await make("Just now", 0),
	];
	let closed = false;
	page.render(
		<ArchiveSheet
			close={() => {
				closed = true;
			}}
			route={at({ kind: "place", place })}
		/>,
	);
	assert.equal(isOn(await box(/^Fix the cart/)(page)), true);
	assert.equal(isOn(await box(/^Old notes/)(page)), true);
	assert.equal(isOn(await box(/^Read me.*New answer/)(page)), false);
	assert.equal(isOn(await box(/^Broken.*Failed/)(page)), false);
	assert.match(group("stays"), /Busy.*Working or queued/);
	assert.ok(page.screen.queryByText("Just now") === null, "too fresh");
	assert.ok(page.screen.queryByRole("checkbox", { name: /^Busy/ }) === null);
	await page.loaded();
	await page.user.click(await box(/^Old notes/)(page));
	await page.user.click(await box(/^Design.*Pinned/)(page));
	await press(page, "Archive 2");
	await page.screen.findByText("2 sessions archived", undefined, { timeout: 60_000 });
	const states = () => Promise.all([cart, old, pinned, unseen, failed, busy, fresh].map(isArchived));
	assert.deepEqual(await states(), [true, false, true, false, false, false, false]);
	await press(page, "Undo");
	await page.screen.findByText("2 sessions restored");
	assert.deepEqual(await states(), [false, false, false, false, false, false, false]);
	await press(page, "Done");
	assert.equal(closed, true);
});

it("filters by how long they rested, and says when nothing is there", async () => {
	const page = await open();
	const place = await makeProject(page.team, page.person, "Webshop");
	await makeSession(place, page.person, "Three days", 3);
	page.render(<ArchiveSheet close={() => undefined} route={at({ kind: "place", place })} />);
	await box(/^Three days/)(page);
	await press(page, "30 days");
	await page.screen.findByText("No finished session has rested that long.");
	assert.equal(page.screen.getByRole("button", { name: "Archive" }).matches(":disabled, [aria-disabled=true]"), true);
	await press(page, "7 days");
	await press(page, "Any time");
	await box(/^Three days/)(page);
});

it("turns the rule on only after showing what it would archive, and off again", async () => {
	const page = await open();
	const place = await makeProject(page.team, page.person, "Webshop");
	await makeSession(place, page.person, "Long done", 20);
	await makeSession(place, page.person, "Long failed", 20, "failed");
	const young = await makeSession(place, page.person, "Young", 2);
	page.render(<TidyScreen />);
	await page.screen.findByText(/^Off\./);
	assert.equal(await ruleOf(page.person), null);
	await press(page, "Turn on");
	await page.screen.findByText("1 session would be archived now");
	assert.match(document.querySelector("[data-tidy-would]")!.textContent!, /Long done/);
	assert.match(group("stays"), /Long failed.*Failed/);
	const days = page.screen.getByRole("textbox", { name: "Days without anything new" });
	await page.user.clear(days);
	await page.screen.findByText("Give a whole number from 1 to 365.");
	await page.user.type(days, "1");
	await page.screen.findByText("2 sessions would be archived now");
	assert.equal(await isArchived(young), false, "a preview archives nothing");
	await page.user.clear(days);
	await page.user.type(days, "14");
	await page.screen.findByText("1 session would be archived now");
	await press(page, "Turn on");
	await page.screen.findByText(/^On: after 14 days without anything new/);
	assert.deepEqual(await ruleOf(page.person), { isOn: true, days: 14, places: null });
	await page.screen.findByText(/by your rule/, undefined, { timeout: 60_000 });
	await page.screen.findByText("at rest for 20 days");
	await press(page, "Restore");
	await page.screen.findByRole("link", { name: "Restored" });
	await press(page, "Turn off");
	await page.screen.findByText(/^Off\./);
	assert.equal((await ruleOf(page.person))?.isOn, false);
});

function Card({ request }: { readonly request: RequestId }) {
	const state = useRequest(request);
	return <RequestSheet state={state} />;
}

it("shows an agent's proposal as a card, and archives what its person ticked, once", async () => {
	const page = await open();
	const place = await makeProject(page.team, page.person, "Webshop");
	const agent = await makeSession(place, page.person, "Tidier", 0);
	const [plain, unseen] = [
		await makeSession(place, page.person, "Plain", 9),
		await makeSession(place, page.person, "Read me", 9, "unseen"),
	];
	const request = await propose(agent, [plain, unseen]);
	page.render(<Card request={request} />);
	assert.equal(isOn(await box(/^Plain/)(page)), true);
	assert.equal(isOn(await box(/^Read me.*New answer/)(page)), false);
	await press(page, "Archive 1");
	await page.screen.findByText(/1 session archived/, undefined, { timeout: 60_000 });
	assert.deepEqual([await isArchived(plain), await isArchived(unseen)], [true, false]);
});

it("says of a snoozed session until when, unticked, in the list, the preview and an agent's card", async () => {
	const page = await open();
	const place = await makeProject(page.team, page.person, "Webshop");
	const make = (name: string) => makeSession(place, page.person, name, 20);
	const [plain, later, needed, back] = [
		await make("Plain"),
		await make("Later"),
		await make("Needed"),
		await make("Returned"),
	];
	const until = new Date(2031, 2, 4, 9).getTime();
	await snooze(later, page.person, { kind: "until", at: Date.now(), until, answered: 0 });
	await snooze(needed, page.person, { kind: "until", at: Date.now(), until: 0, answered: 0 });
	await snooze(back, page.person, { kind: "back", why: "time" });
	page.render(<ArchiveSheet close={() => undefined} route={at({ kind: "place", place })} />);
	assert.equal(isOn(await box(/^Plain/)(page)), true);
	assert.equal(isOn(await box(/^Later.*Snoozed until .*Mar.*4.*9:00/)(page)), false);
	assert.equal(isOn(await box(/^Needed.*Snoozed until it needs you/)(page)), false);
	assert.equal(isOn(await box(/^Returned.*Back from snooze, not opened yet/)(page)), false);
	await page.loaded();
	page.render(<TidyScreen />);
	await press(page, "Turn on");
	await page.screen.findByText("1 session would be archived now");
	assert.match(group("stays"), /Later.*Snoozed until/);
	await page.loaded();
	const agent = await makeSession(place, page.person, "Tidier", 0);
	const request = await propose(agent, [plain, later]);
	page.render(<Card request={request} />);
	assert.equal(isOn(await box(/^Plain/)(page)), true);
	const card = await box(/^Later.*Snoozed until/)(page);
	assert.equal(isOn(card), false);
	// Agreed to, it goes all the same.
	await page.loaded();
	await page.user.click(card);
	await press(page, "Archive 2");
	await page.screen.findByText(/2 sessions archived/, undefined, { timeout: 60_000 });
	assert.deepEqual(await Promise.all([plain, later, needed, back].map(isArchived)), [true, true, false, false]);
});

function App() {
	return (
		<>
			<PageView current page={usePageView()} />
			<Modal />
		</>
	);
}
/** Draws the window the address names, as the chrome's frame does (it is not on this page). */
function Modal() {
	const shown = useModalRouteView();
	const isShown = shown.kind === "modal-route";
	const place = useHostedRoute(
		isShown ? shown.modalRoute.route : undefined,
		isShown ? shown.piece : [],
		isShown ? shown.onPiece : () => undefined,
	);
	if (!isShown || place === undefined) return null;
	const { component: View } = shown.modalRoute;
	return <View close={() => closeModalRoute()} route={place as never} />;
}

it("folds the archived in one row of Pi's own sidebar, opens the window from a project's menu, and keeps a session", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp), facets: [machines] });
	const place = await makeProject(page.pi, page.person, "Webshop");
	const session = await makeSession(place, page.person, "Fix the cart", 3);
	page.render(<App />);
	await waitFor(() => assert.ok(document.querySelector('[data-tidy-rail="empty"]') !== null));
	const ways = await page.screen.findAllByRole("link", { name: "Finished sessions" });
	assert.equal(ways.length, 1, "Pi's own tree doesn't list the page a second time");
	const menuOf = async (name: string, item: string) => {
		const link = await page.screen.findByRole("link", { name: new RegExp(`^${name}`) });
		await page.loaded();
		link.focus();
		await page.user.keyboard("{Shift>}{F10}{/Shift}");
		await page.user.click(await page.screen.findByRole("menuitem", { name: item }));
	};
	await menuOf("Webshop", "Archive finished sessions…");
	await press(page, "Archive 1");
	await page.screen.findByText("1 session archived", undefined, { timeout: 60_000 });
	await press(page, "Done");
	await press(page, "1 done");
	await page.loaded();
	await page.user.click(document.querySelector(`[data-tidy-archived="${session}"]`)!);
	await waitFor(async () => assert.equal(await isArchived(session), false));
	await waitFor(() => assert.ok(location.pathname.includes(session)));
	await menuOf("Fix the cart", "Keep: never archive");
	await menuOf("Webshop", "Archive finished sessions…");
	await waitFor(() => assert.match(group("stays"), /Fix the cart.*You keep it/));
});

it("leaves its row to a sidebar whose lists have the archived, and gives it the ways to its page and list", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp), facets: [sidebar(true)] });
	const place = await makeProject(page.pi, page.person, "Webshop");
	const session = await makeSession(place, page.person, "Fix the cart", 3);
	page.render(
		<>
			<App />
			<Menus />
		</>,
	);
	await page.screen.findByRole("link", { name: /^Webshop/ });
	await page.loaded();
	assert.ok(document.querySelector("[data-tidy-rail]") === null);
	const run = (id: string, open: (to: Target) => void = () => assert.fail("it opens no page")) =>
		items.find((each) => each.id === id)!.run({ sessions: [session] }, { open });
	const opened: Target[] = [];
	run("edgardo.tidy.page", (to) => void opened.push(to));
	assert.equal(opened[0]?.kind, "thing");
	run("edgardo.tidy.archive-chats");
	assert.equal(isOn(await box(/^Fix the cart/)(page)), true);
	await page.loaded();
});
