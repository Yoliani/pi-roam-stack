// The person's own order of the captains in the coding app's own sidebar, in a page of a real browser on a real server:
// moved by a real drag of the mouse and from the row's menu, and kept for the person.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { componentOf, homePath, PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { waitFor } from "@testing-library/dom";
import { Captain } from "../contract.ts";
import { CaptainOrder } from "../preferences.ts";
import { makeCaptain } from "./captain-world.node.ts";

const PHONE = { width: 402, height: 874, phone: true };
const BUILT_INS = "things environments sessions transcript mentions layout coding commands providers preferences".split(
	" ",
);

/** The title bar is the chrome's, which isn't here: its items stand in the page, the sidebar's button on a phone too. */
const BAR = [componentOf(TitleBarItem, ({ children }) => <>{children}</>)];

const App = () => <PageView current page={usePageView()} />;

const items = () => [...document.querySelectorAll<HTMLElement>("[data-captains] [data-captain]")];
const names = () => items().map((item) => item.querySelector("[data-coding-row-name]")?.textContent ?? "");
const listed = (...wanted: string[]) => waitFor(() => assert.deepEqual(names(), wanted));
const itemOf = (name: string) => items()[names().indexOf(name)]!;
const linkOf = (name: string) => itemOf(name).querySelector<HTMLElement>("[data-coding-row]")!;

/** The coding app with captains Anchor, Beacon and Compass, none of them open. */
async function opened() {
	const page = await componentPage({
		as: "owner",
		address: homePath([], CodingApp),
		builtIns: BUILT_INS,
		components: BAR,
	});
	const made: Record<string, WorkspaceId> = {};
	for (const name of ["Compass", "Anchor", "Beacon"]) {
		const { captain } = await makeCaptain(page.team);
		await page.things.renameWorkspace({ workspace: captain, name });
		made[name] = captain;
	}
	page.render(<App />);
	await listed("Anchor", "Beacon", "Compass");
	await page.loaded();
	return { page, made };
}

const mine = (page: ComponentPage) => page.host.get(MyPreferences, { key: CaptainOrder.name }, context);
const kept = async (page: ComponentPage, made: Record<string, WorkspaceId>) => {
	const { value } = await until((await mine(page)).current, () => true, context);
	return (value as WorkspaceId[]).map((id) => Object.keys(made).find((name) => made[name] === id));
};

/** Holds captain `name` with the mouse over a point `share` down captain `over`. */
async function drag(page: ComponentPage, name: string, over: string, share: number) {
	const { mouse } = page.user;
	await mouse.move(linkOf(name));
	await mouse.down();
	const from = linkOf(name).getBoundingClientRect();
	await mouse.move({ x: from.left + 20, y: from.top + 25 });
	const box = itemOf(over).getBoundingClientRect();
	const to = { x: box.left + 60, y: box.top + box.height * share };
	// The browser says "enter" at the first move over an element, and "over" only from the second one on.
	for (let move = 0; move < 4; move++) await mouse.move(to);
}

/** The titles of the row's menu for its place in the list, once it is open. */
async function menuOf(page: ComponentPage, name: string) {
	await page.user.hover(linkOf(name));
	await page.user.click(itemOf(name).querySelector("[data-coding-more]")!);
	const all = () => [...document.querySelectorAll<HTMLElement>("[data-coding-action]")];
	await waitFor(() => assert.ok(all().some((each) => each.dataset.codingAction === "edgardo.captains.settings")));
	return all()
		.map((each) => each.textContent ?? "")
		.filter((title) => /^(Move (up|down)|Sort captains by name)$/.test(title));
}
const menuClosed = () => waitFor(() => assert.ok(document.querySelector("[data-coding-action]") === null));
async function pick(page: ComponentPage, title: string) {
	await page.user.click(page.screen.getByText(title));
	await menuClosed();
}

it("moves a captain by a drag, with a line where it lands, and keeps it for the next time", async () => {
	const { page, made } = await opened();
	const place = location.href;
	await drag(page, "Compass", "Anchor", 0.2);
	await waitFor(() => assert.equal(itemOf("Anchor").dataset.captainLanding, "before"));
	assert.equal(document.querySelectorAll("[data-captain-landing]").length, 1);
	assert.ok(itemOf("Compass").dataset.captainDragged !== undefined);
	assert.deepEqual(names(), ["Anchor", "Beacon", "Compass"], "nothing moves before the drop");
	await page.user.mouse.up();
	await listed("Compass", "Anchor", "Beacon");
	assert.ok(document.querySelector("[data-captain-landing], [data-captain-dragged]") === null);
	assert.equal(location.href, place, "a drag opens nothing");
	await waitFor(async () => assert.deepEqual(await kept(page, made), ["Compass", "Anchor", "Beacon"]));

	await drag(page, "Compass", "Beacon", 0.9);
	await waitFor(() => assert.equal(itemOf("Beacon").dataset.captainLanding, "after"));
	await page.user.mouse.up();
	await listed("Anchor", "Beacon", "Compass");
	// Where it stands already there is no line, and a drop changes nothing.
	await drag(page, "Beacon", "Compass", 0.2);
	await waitFor(() => assert.ok(itemOf("Beacon").dataset.captainDragged !== undefined));
	assert.ok(document.querySelector("[data-captain-landing]") === null);
	await page.user.mouse.up();
	await drag(page, "Beacon", "Anchor", 0.2);
	await page.user.mouse.up();
	await listed("Beacon", "Anchor", "Compass");
	await page.loaded();

	page.render(null);
	page.render(<App />);
	await listed("Beacon", "Anchor", "Compass");
	await page.loaded();
	await page.user.click(linkOf("Compass"));
	await waitFor(() => assert.ok(location.pathname.includes(made.Compass!), "a plain press still opens it"));
});

it("moves an open crew with its captain, whose fold still works", async () => {
	const { page, made } = await opened();
	const by = { kind: "person", person: page.person } as const;
	const session = { kind: SessionWorkspace.name, workspace: made.Beacon!, name: "Measure", input: {}, by };
	await page.things.makeWorkspace(session);
	const fold = () => itemOf("Beacon").querySelector<HTMLElement>("[data-captain-fold]")!;
	await waitFor(() => assert.ok(fold() !== null));
	await page.user.click(fold());
	const crew = () => itemOf("Beacon").querySelectorAll("[data-captain-crew]").length;
	await waitFor(() => assert.equal(crew(), 1));
	await page.loaded();
	await drag(page, "Beacon", "Anchor", 0.2);
	await page.user.mouse.up();
	await listed("Beacon", "Anchor", "Compass");
	assert.equal(crew(), 1);
	// Past the whole of it, crew and all.
	await drag(page, "Compass", "Beacon", 0.9);
	await waitFor(() => assert.equal(itemOf("Anchor").dataset.captainLanding, "before"));
	await page.user.mouse.up();
	await listed("Beacon", "Compass", "Anchor");
	await page.user.click(fold());
	await waitFor(() => assert.equal(crew(), 0));
});

it("moves a captain from its row's menu, only where it can go, and sorts by name again", async () => {
	const { page, made } = await opened();
	assert.deepEqual(await menuOf(page, "Anchor"), ["Move down"]);
	await pick(page, "Move down");
	await listed("Beacon", "Anchor", "Compass");
	assert.deepEqual(await menuOf(page, "Anchor"), ["Move up", "Move down", "Sort captains by name"]);
	await pick(page, "Move down");
	await listed("Beacon", "Compass", "Anchor");
	assert.deepEqual(await menuOf(page, "Anchor"), ["Move up", "Sort captains by name"]);
	await pick(page, "Move up");
	await listed("Beacon", "Anchor", "Compass");
	// With the keyboard alone; the focus stays with the captain.
	linkOf("Compass").focus();
	await page.user.keyboard("{Shift>}{F10}{/Shift}");
	await waitFor(() => assert.ok(page.screen.queryByText("Move up") !== null));
	await page.loaded();
	for (let tries = 0; tries < 20 && document.activeElement?.textContent !== "Move up"; tries++)
		await page.user.keyboard("{ArrowDown}");
	await page.user.keyboard("{Enter}");
	await menuClosed();
	await listed("Beacon", "Compass", "Anchor");
	await waitFor(() => assert.ok(document.activeElement === linkOf("Compass")));
	await menuOf(page, "Compass");
	await pick(page, "Sort captains by name");
	await listed("Anchor", "Beacon", "Compass");
	await waitFor(async () => assert.deepEqual(await kept(page, made), []));
	assert.deepEqual(await menuOf(page, "Beacon"), ["Move up", "Move down"]);
	await page.user.keyboard("{Escape}");
	await menuClosed();
});

it("moves a captain from its menu on a phone", async () => {
	const { page } = await opened();
	await page.setViewport(PHONE);
	const drawer = () => document.querySelector("[data-coding-rail-open]");
	await waitFor(() => assert.ok(drawer() !== null));
	await page.user.click(drawer()!);
	await listed("Anchor", "Beacon", "Compass");
	await page.loaded();
	await page.user.click(itemOf("Beacon").querySelector("[data-coding-more]")!);
	await waitFor(() => assert.ok(page.screen.queryByText("Move up") !== null));
	await page.loaded();
	await pick(page, "Move up");
	await listed("Beacon", "Anchor", "Compass");
});

it("puts a new captain last, and one archived and restored back in its place", async () => {
	const { page, made } = await opened();
	await menuOf(page, "Compass");
	await pick(page, "Move up");
	await listed("Anchor", "Compass", "Beacon");
	const { captain } = await makeCaptain(page.team);
	await page.things.renameWorkspace({ workspace: captain, name: "Aardvark" });
	await listed("Anchor", "Compass", "Beacon", "Aardvark");
	const archive = (archived: boolean) =>
		page.things.setArchived({ workspace: made.Compass!, parent: page.team, archived });
	await archive(true);
	await listed("Anchor", "Beacon", "Aardvark");
	// Also when others move meanwhile.
	await menuOf(page, "Aardvark");
	await pick(page, "Move up");
	await listed("Anchor", "Aardvark", "Beacon");
	await archive(false);
	await listed("Anchor", "Compass", "Aardvark", "Beacon");
});

it("loses no move and no captain when the next one comes before the first is kept, or from elsewhere", async () => {
	const { page, made } = await opened();
	const first = page.calls.hold(MyPreferences, "set");
	await drag(page, "Compass", "Anchor", 0.2);
	await page.user.mouse.up();
	await first.made;
	await listed("Compass", "Anchor", "Beacon");
	await drag(page, "Beacon", "Anchor", 0.2);
	await page.user.mouse.up();
	await listed("Compass", "Beacon", "Anchor");
	first.release();
	await page.loaded();
	assert.deepEqual(names(), ["Compass", "Beacon", "Anchor"]);
	assert.deepEqual([...(await kept(page, made))].sort(), ["Anchor", "Beacon", "Compass"]);
	// Another device's order that knows only one of them: the others stay, after it.
	const elsewhere = await mine(page);
	await elsewhere.set({ version: CaptainOrder.version, value: [made.Beacon!] }, context);
	await listed("Beacon", "Compass", "Anchor");
	await menuOf(page, "Anchor");
	await pick(page, "Move up");
	await listed("Beacon", "Anchor", "Compass");
	await waitFor(async () => assert.deepEqual(await kept(page, made), ["Beacon", "Anchor", "Compass"]));
});

it("lists every captain of many, so that one of a later page can stand first", async () => {
	const page = await componentPage({ as: "owner", address: homePath([], CodingApp), builtIns: BUILT_INS });
	const by = { kind: "person", person: page.person } as const;
	const all: string[] = [];
	let last: WorkspaceId | undefined;
	for (let at = 1; at <= 120; at++) {
		const name = `Captain ${String(at).padStart(3, "0")}`;
		last = await page.things.makeWorkspace({ kind: Captain.name, workspace: page.team, name, input: {}, by });
		all.push(name);
	}
	await (await mine(page)).set({ version: CaptainOrder.version, value: [last!] }, context);
	page.render(<App />);
	await listed(all.at(-1)!, ...all.slice(0, -1));
});

it("says so when a move can't be kept, and puts the captain back", async () => {
	const { page } = await opened();
	page.calls.refuse(MyPreferences, "set", new Error("The disk is full."));
	await drag(page, "Compass", "Anchor", 0.2);
	await page.user.mouse.up();
	await waitFor(() => assert.ok(document.querySelector("[data-captains] [role=alert]") !== null));
	await listed("Anchor", "Beacon", "Compass");
});
