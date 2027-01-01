// Snoozing in the real coding app's sidebar, on a real server: what leaves the lists and is still found, everything that
// brings it back, and what it leaves alone.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { MyMarks, RequestInbox, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { navigate, PageView, useHostedRoute, usePageView } from "@earendil-works/pi-roam/v1/web";
import { closeModalRoute, useModalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor, within } from "@testing-library/dom";
import { choicesAt, SnoozeTerms } from "../snooze.ts";
import { look } from "./look.ts";
import { another, ask, facts, folder, marksOf, prefer, setMark } from "./world.node.ts";
import { CODING, otherMachine, project, SIDEBAR, session, thisDevice } from "./world.ts";

function Page() {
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

const HOUR = 3_600_000;
const realNow = Date.now;
afterEach(() => {
	Date.now = realNow;
	navigate(CODING);
});
/** The page's clock reads `ms` later, or earlier, from now on; the person comes back to it. */
function passes(ms: number): void {
	Date.now = () => realNow() + ms;
	window.dispatchEvent(new Event("focus"));
}

const open = (as: Parameters<typeof componentPage>[0]["as"] = "owner") =>
	componentPage({ as, address: CODING, builtIns: SIDEBAR, facets: [look] });
const rowsIn = (selector: string) =>
	[...document.querySelectorAll(`${selector} [data-machine-session]`)].map((row) =>
		row.getAttribute("data-machine-session"),
	);
const chats = () => rowsIn('[data-sidebar-section="chats"]');
const projects = () => rowsIn('[data-sidebar-section="projects"]');
const away = () => rowsIn('[data-sidebar-section="snoozed"]');
const count = () => document.querySelector("[data-snoozed-count]")?.getAttribute("data-snoozed-count") ?? "0";
const back = (id: string) =>
	document.querySelector(`[data-machine-session="${id}"] [data-snooze-back]`)?.getAttribute("data-snooze-back");

async function menuOf(page: ComponentPage, name: RegExp): Promise<(string | null)[]> {
	const link = await page.screen.findByRole("link", { name });
	await page.loaded();
	link.focus();
	await page.user.keyboard("{Shift>}{F10}{/Shift}");
	await page.screen.findByRole("menuitem", { name: /^Rename/ });
	await page.loaded();
	return page.screen.getAllByRole("menuitem").map(({ textContent }) => textContent);
}
async function openWindow(page: ComponentPage, name: RegExp) {
	await menuOf(page, name);
	await page.user.click(page.screen.getByRole("menuitem", { name: "Snooze…" }));
	return within(await page.screen.findByRole("dialog", { name: /^Snooze / }));
}
/** Snoozes the session of that name from its menu, by one of the times on offer. */
async function snooze(page: ComponentPage, name: RegExp, choice: string) {
	await openWindow(page, name);
	await waitFor(() => assert.ok(document.querySelector(`[data-snooze-choice="${choice}"]:enabled`) !== null));
	await page.loaded();
	await page.user.click(document.querySelector(`[data-snooze-choice="${choice}"]`)!);
	await waitFor(() => assert.equal(document.querySelectorAll("[role=dialog]").length, 0));
}
/** Fills a field for a day or a time, whose parts a browser takes in the order of its language. */
function fill(field: HTMLInputElement, value: string): void {
	Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, value);
	field.dispatchEvent(new Event("input", { bubbles: true }));
}
const unfold = async (page: ComponentPage) => {
	await page.loaded();
	await page.user.click(page.screen.getByRole("button", { name: /^Snoozed/ }));
};

async function world(as?: Parameters<typeof open>[0]) {
	const page = await open(as);
	const mac = await thisDevice(page);
	const shop = await project(page, "Shop", mac, await folder("shop"));
	const cart = await session(page, shop, "Fix cart", mac);
	const first = await session(page, page.pi, "First chat", mac);
	const second = await session(page, page.pi, "Second chat", mac);
	page.render(<Page />);
	await waitFor(() => {
		assert.deepEqual(chats(), [second, first]);
		assert.deepEqual(projects(), [cart]);
	});
	return { page, mac, shop, cart, first, second };
}

it("takes a snoozed session out of the lists into a folded group, and brings it back by hand, marked", async () => {
	const { page, shop, cart, first, second } = await world();
	await snooze(page, /^First chat/, "hour");
	await waitFor(() => assert.deepEqual([chats(), count()], [[second], "1"]));
	assert.deepEqual(away(), [], "folded at first");
	await snooze(page, /^Fix cart/, "needed");
	await waitFor(() => assert.deepEqual([projects(), count()], [[], "2"]));
	assert.match(document.querySelector(`[data-machine-place="${shop}"]`)?.textContent ?? "", /1 snoozed/);
	await unfold(page);
	await waitFor(() => assert.deepEqual(away(), [first, cart]));
	// At their row's end, where a time stands: when each returns.
	const lines = [...document.querySelectorAll("[data-snoozed-until]")].map(({ textContent }) => textContent);
	assert.match(lines[0]!, /\d:\d\d/);
	assert.equal(lines[1], "when needed");
	await page.loaded();
	// No press on the row brings it back: that is in its menu alone, which says why where it can't.
	assert.equal(page.screen.queryAllByRole("button", { name: /Bring back/ }).length, 0);
	page.calls.refuse(MyMarks, "set", new Error("the marks are away"));
	await menuOf(page, /^Fix cart/);
	await page.user.click(page.screen.getByRole("menuitem", { name: "Bring back now" }));
	await page.screen.findByText(/the marks are away/);
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.equal(count(), "2"));
	await page.loaded();
	await menuOf(page, /^Fix cart/);
	await page.user.click(page.screen.getByRole("menuitem", { name: "Bring back now" }));
	await waitFor(() => assert.deepEqual([projects(), back(cart), count()], [[cart], "hand", "1"]));
	// Its menu does the same, and changes the time.
	const items = await menuOf(page, /^First chat/);
	assert.ok(items.includes("Snooze…"));
	await page.user.click(page.screen.getByRole("menuitem", { name: "Bring back now" }));
	// Back, it stands first though the other is newer.
	await waitFor(() => assert.deepEqual([chats(), back(first), count()], [[first, second], "hand", "0"]));
	// Opened, its mark goes, and it is where it was.
	await page.loaded();
	await page.user.click(page.screen.getByRole("link", { name: /^First chat/ }));
	await waitFor(() => assert.deepEqual([chats(), back(first)], [[second, first], undefined]));
	await waitFor(async () => assert.deepEqual(await marksOf(page.person, first), []));
	await page.loaded();
});

it("brings a session back when its time has come, and after a night in which nothing ran", async () => {
	const { page, first, second } = await world();
	await snooze(page, /^First chat/, "hour");
	await snooze(page, /^Second chat/, "tomorrow");
	await waitFor(() => assert.equal(count(), "2"));
	assert.match(document.querySelector('[data-sidebar-section="chats"]')?.textContent ?? "", /2 snoozed/);
	passes(HOUR - 60_000);
	await page.loaded();
	assert.equal(count(), "2");
	passes(HOUR + 60_000);
	await waitFor(() => assert.deepEqual([chats(), back(first)], [[first], "time"]));
	// Written, so that it stays back also by a clock that is behind.
	await waitFor(async () =>
		assert.ok((await marksOf(page.person, first)).includes(JSON.stringify({ kind: "back", why: "time" }))),
	);
	passes(0);
	await page.loaded();
	assert.deepEqual(chats(), [first]);
	passes(80 * HOUR);
	await waitFor(() => assert.deepEqual([count(), back(second)], ["0", "time"]));
	await page.loaded();
});

it("shows a session whose snooze lies ahead of a clock turned back", async () => {
	const { page, first } = await world();
	await snooze(page, /^First chat/, "hour");
	await waitFor(() => assert.equal(count(), "1"));
	passes(-24 * HOUR);
	await waitFor(() => assert.deepEqual([count(), back(first)], ["0", "time"]));
	await page.loaded();
});

it("brings it back when it asks, fails or answers, and keeps it there once that is over", async () => {
	const { page, cart, first, second } = await world();
	await facts(first, { answeredAt: 1_000 });
	for (const name of [/^First chat/, /^Second chat/, /^Fix cart/]) await snooze(page, name, "tomorrow");
	await waitFor(() => assert.equal(count(), "3"));
	// At work, or said again what it had said: neither needs anybody.
	await facts(second, { attention: "working" });
	await facts(first, { answeredAt: 1_000, attention: "working" });
	await page.loaded();
	assert.equal(count(), "3");
	await ask(cart, "Apply it now?");
	await waitFor(() => assert.deepEqual([projects(), back(cart)], [[cart], "asks"]));
	await facts(second, { attention: "failed" });
	await waitFor(() => assert.deepEqual([chats(), back(second)], [[second], "failed"]));
	await facts(first, { answeredAt: 2_000 });
	await waitFor(() => assert.deepEqual([count(), back(first)], ["0", "answer"]));
	const kept = async (id: SessionId, why: string) =>
		assert.ok((await marksOf(page.person, id)).includes(JSON.stringify({ kind: "back", why })), why);
	await waitFor(() => kept(second, "failed"));
	await waitFor(() => kept(cart, "asks"));
	// Tried again by somebody else: still there, and still marked.
	const marked = () => document.querySelector(`[data-machine-session="${second}"] [data-session-mark="failed"]`);
	await waitFor(() => assert.ok(marked() !== null));
	await facts(second, { attention: "none" });
	await waitFor(() => assert.ok(marked() === null));
	assert.equal(back(second), "failed");
	await page.loaded();
});

it("shows every snoozed session while the open questions can't be read", async () => {
	const { page, first, second } = await world();
	await snooze(page, /^First chat/, "tomorrow");
	await waitFor(() => assert.deepEqual([chats(), count()], [[second], "1"]));
	await page.loaded();
	for (let times = 0; times < 2; times++)
		page.calls.refuse(RequestInbox, "actionablePage", new Error("the inbox is away"));
	await ask(first, "Which one?");
	await waitFor(() => assert.deepEqual([chats(), count()], [[second, first], "0"]));
	await page.loaded();
	// Read again, it is one that asks.
	await ask(first, "Or both?");
	await waitFor(() => assert.equal(back(first), "asks"));
	await page.loaded();
});

it("finds the question beyond the first fifty", async () => {
	const { page, mac, first, second } = await world();
	await snooze(page, /^First chat/, "tomorrow");
	await waitFor(() => assert.equal(count(), "1"));
	const busy = await session(page, page.pi, "Asks a lot", mac);
	for (let index = 0; index < 51; index++) await ask(busy, `Question ${index}`);
	await ask(first, "And this?");
	await waitFor(() => assert.equal(back(first), "asks"));
	assert.ok(chats().includes(second));
	await page.loaded();
});

it("ends a snooze by opening the session, wherever from, and by writing in it on another screen", async () => {
	const { page, first, second } = await world();
	const at = (id: string) => navigate(`${CODING.replace(/^\//, `/at/w/${id}`)}`);
	at(first);
	await waitFor(() => assert.ok(location.pathname.includes(first)));
	await page.loaded();
	// The one on screen: the start screen takes its place.
	await snooze(page, /^First chat/, "tomorrow");
	await waitFor(() => assert.ok(decodeURIComponent(location.pathname).includes("~new")));
	await waitFor(() => assert.deepEqual([chats(), count()], [[second], "1"]));
	await page.loaded();
	assert.equal(count(), "1", "nobody opened it");
	at(first);
	await waitFor(() => assert.deepEqual([count(), back(first)], ["0", undefined]));
	assert.ok(chats().includes(first));
	await waitFor(async () => assert.deepEqual(await marksOf(page.person, first), []));
	// Snoozed on another device while it is on screen here: it stays so until something is written.
	const terms = { kind: "until", at: Date.now(), until: Date.now() + HOUR, answered: Date.now() };
	await setMark(page.person, first, "edgardo.machines.snooze", JSON.stringify(terms));
	await setMark(page.person, first, "edgardo.machines.snoozed", true);
	await waitFor(() => assert.equal(count(), "1"));
	await page.loaded();
	assert.equal(count(), "1");
	await facts(first, { touchedAt: Date.now() + 5_000 });
	await waitFor(() => assert.deepEqual([count(), back(first)], ["0", undefined]));
	await page.loaded();
});

it("takes a day and a time of one's own, and none that has passed", async () => {
	const { page, first } = await world();
	const dialog = await openWindow(page, /^First chat/);
	const button = await dialog.findByRole("button", { name: "Snooze" });
	const [day, time] = [dialog.getByLabelText("Day"), dialog.getByLabelText("Time")] as HTMLInputElement[];
	await waitFor(() => assert.equal((button as HTMLButtonElement).disabled, false));
	fill(day!, "2020-01-01");
	await dialog.findByText("Choose a time to come.");
	assert.equal((button as HTMLButtonElement).disabled, true);
	const year = new Date().getFullYear() + 1;
	fill(day!, `${year}-03-04`);
	fill(time!, "07:30");
	await waitFor(() => assert.equal((button as HTMLButtonElement).disabled, false));
	await page.user.click(button);
	await waitFor(() => assert.equal(count(), "1"));
	const said = (await marksOf(page.person, first)).find((each) => String(each).startsWith("{"));
	assert.equal(JSON.parse(String(said)).until, new Date(year, 2, 4, 7, 30).getTime());
	await page.loaded();
});

it("says a return more than a week away by its date, with the hour in the tooltip", async () => {
	const { page, first } = await world();
	const until = new Date(Date.now() + 30 * 24 * HOUR).setHours(7, 30, 0, 0);
	const terms = { kind: "until", at: Date.now(), until, answered: 0 };
	await setMark(page.person, first, "edgardo.machines.snooze", JSON.stringify(terms));
	await setMark(page.person, first, "edgardo.machines.snoozed", true);
	await waitFor(() => assert.equal(count(), "1"));
	// Folded at first, with its sign and its count.
	const head = page.screen.getByRole("button", { name: /^Snoozed/ });
	assert.equal(head.getAttribute("aria-expanded"), "false");
	assert.ok(head.querySelector("svg") !== null);
	assert.match(head.textContent ?? "", /1$/);
	await unfold(page);
	await waitFor(() => assert.deepEqual(away(), [first]));
	const said = document.querySelector("[data-snoozed-until]")!;
	assert.doesNotMatch(said.textContent ?? "", /:/);
	assert.match(said.getAttribute("title") ?? "", /7:30/);
	await page.loaded();
});

it("offers each time that fits, by its weekday", async () => {
	const { page } = await world();
	await openWindow(page, /^First chat/);
	await waitFor(() => assert.ok(document.querySelector("[data-snooze-choice]") !== null));
	assert.deepEqual(
		[...document.querySelectorAll("[data-snooze-choice]")].map((each) => each.getAttribute("data-snooze-choice")),
		choicesAt(Date.now()).map(({ id }) => id),
	);
	await page.loaded();
});

it("doesn't snooze one that waits for the person or failed, and says why", async () => {
	const { page, first, second } = await world();
	await ask(first, "Apply it now?");
	const waiting = '[data-sidebar-section="chats"] [data-session-status="asks"]';
	await waitFor(() => assert.equal(document.querySelectorAll(waiting).length, 1));
	const waits = await openWindow(page, /^First chat/);
	await waits.findByText(/^It waits for your answer/);
	assert.equal(document.querySelectorAll("[data-snooze-choice]").length, 0);
	closeModalRoute();
	await waitFor(() => assert.equal(document.querySelectorAll("[role=dialog]").length, 0));
	await facts(second, { attention: "failed" });
	const failed = await openWindow(page, /^Second chat/);
	await failed.findByText(/^It failed/);
	await page.loaded();
});

it("leaves pinned sessions alone, also one pinned while it was snoozed", async () => {
	const { page, first, second } = await world();
	await snooze(page, /^First chat/, "tomorrow");
	await waitFor(() => assert.equal(count(), "1"));
	for (const each of [first, second]) await setMark(page.person, each, "pi.coding.pinned", true);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-coding-pinned-item]").length, 2));
	assert.deepEqual([chats(), count()], [[], "0"]);
	assert.equal(document.querySelectorAll("[data-snoozed-until]").length, 0);
	assert.ok(!(await menuOf(page, /^Second chat/)).includes("Snooze…"));
	await page.loaded();
});

it("changes nothing for another person who sees the session", async () => {
	const { page, first, second } = await world();
	const berta = await another("Berta", [page.pi]);
	await setMark(page.person, first, "edgardo.machines.snoozed", true);
	await setMark(
		page.person,
		first,
		SnoozeTerms.name,
		JSON.stringify({ kind: "until", at: Date.now(), until: 0, answered: 0 }),
	);
	await waitFor(() => assert.deepEqual([chats(), count()], [[second], "1"]));
	assert.deepEqual(await marksOf(berta, first), []);
	assert.equal((await marksOf(page.person, first)).length, 2);
	await page.loaded();
});

it("shows a session whose snooze was written halfway or can't be read", async () => {
	const { page, first, second } = await world();
	await setMark(page.person, first, "edgardo.machines.snoozed", true);
	await setMark(
		page.person,
		second,
		SnoozeTerms.name,
		JSON.stringify({ kind: "until", at: 1, until: 0, answered: 0 }),
	);
	await page.loaded();
	assert.deepEqual([chats().sort(), count()], [[first, second].sort(), "0"]);
	// The second of the two writes is refused: the window says so, the session stays.
	await setMark(page.person, first, "edgardo.machines.snoozed", false);
	const dialog = await openWindow(page, /^First chat/);
	await dialog.findByText("In 1 hour");
	await page.loaded();
	page.calls.refuse(MyMarks, "set", new Error("the server is away"));
	await page.user.click(document.querySelector('[data-snooze-choice="hour"]')!);
	await dialog.findByText(/the server is away/);
	assert.ok(chats().includes(first));
	await page.loaded();
});

it("groups by machine with the same group at the end, and marks what is back in a folded project", async () => {
	const page = await open();
	await prefer(page.person, "edgardo.machines.by-machine", true);
	const mac = await thisDevice(page);
	await otherMachine(page, "vps", { sessions: [{ id: "far", name: "Far chat" }], projects: [] });
	const shop = await project(page, "Shop", mac, await folder("shop"));
	const cart = await session(page, shop, "Fix cart", mac);
	page.render(<Page />);
	const here = () => rowsIn('[data-machine="This device"]');
	await waitFor(() => assert.deepEqual(here(), [cart]));
	await snooze(page, /^Fix cart/, "tomorrow");
	await waitFor(() => assert.deepEqual([here(), count()], [[], "1"]));
	await page.user.click(page.screen.getByRole("button", { name: "Hide what is in Shop" }));
	await facts(cart, { answeredAt: 5_000 });
	await waitFor(() =>
		assert.ok(document.querySelector(`[data-machine-place="${shop}"] [data-inside="back"]`) !== null),
	);
	// Another machine's Pi doesn't say what waits there: its sessions have no snooze.
	assert.ok(document.querySelector('[data-remote-session="far"]') !== null);
	await page.loaded();
});

it("shows more than one page of snoozed sessions, and one that is back though the list wasn't read as far", async () => {
	const page = await open();
	const mac = await thisDevice(page);
	const all: WorkspaceId[] = [];
	for (let index = 0; index < 60; index++)
		all.push((await session(page, page.pi, `Chat ${index}`, mac)) as string as WorkspaceId);
	const terms = JSON.stringify({ kind: "until", at: Date.now(), until: Date.now() + HOUR, answered: 0 });
	for (const each of all.slice(0, 55)) {
		await setMark(page.person, each, SnoozeTerms.name, terms);
		await setMark(page.person, each, "edgardo.machines.snoozed", true);
	}
	page.render(<Page />);
	await waitFor(() => assert.equal(count(), "55"));
	assert.equal(chats().length, 5);
	await ask(all[0] as string as SessionId, "Still there?");
	await waitFor(() => assert.equal(chats()[0], all[0]));
	await page.loaded();
});
