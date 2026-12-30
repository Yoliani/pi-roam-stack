// The headings Projects and Chats fold, in the real coding app's sidebar on a real server: what a folded one hides, says
// and still shows, and that it reads nothing for it.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { ReadAt } from "@earendil-works/pi-roam/v1/sessions";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { homePath, navigate, PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { closeModalRoute, openModalRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { RemotePlace, remoteRoute } from "../remote-route.ts";
import { SnoozeTerms } from "../snooze.ts";
import { look } from "./look.ts";
import { ask, facts, folder, prefer, setMark } from "./world.node.ts";
import { CODING, otherMachine, project, SIDEBAR, session, thisDevice } from "./world.ts";

const Page = () => <PageView current page={usePageView()} />;
afterEach(() => navigate(CODING));

const open = () => componentPage({ as: "owner", address: CODING, builtIns: SIDEBAR, facets: [look] });
type Name = "projects" | "chats";
const ROWS = ["data-machine-session", "data-remote-session", "data-machine-place", "data-remote-project"];
const rowsIn = (name: Name) =>
	[...document.querySelectorAll(ROWS.map((row) => `[data-sidebar-section="${name}"] [${row}]`).join())].map((row) =>
		ROWS.map((each) => row.getAttribute(each)).find((id) => id !== null),
	);
const section = (name: Name) => document.querySelector<HTMLElement>(`[data-sidebar-section="${name}"]`)!;
const fold = (name: Name) => section(name).querySelector<HTMLButtonElement>("h2 > button")!;
const isOpen = (name: Name) => fold(name).getAttribute("aria-expanded");
const mark = (name: Name) => fold(name).querySelector("[data-inside]")?.getAttribute("data-inside");
const count = (name: Name) => fold(name).lastElementChild?.textContent;
const press = async (page: ComponentPage, name: Name) => {
	const was = isOpen(name);
	await page.user.click(fold(name));
	await waitFor(() => assert.notEqual(isOpen(name), was));
};
const at = async (page: ComponentPage, id: string) => {
	navigate(`${CODING.replace(/^\//, `/at/w/${id}`)}`);
	await waitFor(() => assert.ok(location.pathname.includes(id)));
	await page.loaded();
};

/** Atlas with Maps in it, each with sessions; Shop, also on the vps; Docs there alone; and chats of both. */
async function world() {
	const page = await open();
	const mac = await thisDevice(page);
	const atlas = await project(page, "Atlas", mac, await folder("atlas"));
	const maps = await project(page, "Maps", mac, await folder("maps"), atlas);
	const names = await session(page, atlas, "Names", mac);
	const routes = await session(page, maps, "Offline routes", mac);
	const tiles = await session(page, maps, "Smaller tiles", mac);
	const first = await session(page, page.pi, "First chat", mac);
	const second = await session(page, page.pi, "Second chat", mac);
	const { machine: vps, change } = await otherMachine(page, "vps", {
		sessions: [
			{ id: "r-chat", name: "Far chat", touchedAt: "1" },
			{ id: "r-docs", name: "Far docs", parent: "p-docs", touchedAt: "1" },
		],
		projects: [{ id: "p-docs", name: "Docs", folder: "/srv/docs" }],
		server: "other-pi",
		root: "other-root",
	});
	page.render(<Page />);
	await waitFor(() => {
		assert.deepEqual(rowsIn("projects"), [atlas, maps, tiles, routes, names, "p-docs", "r-docs"]);
		assert.deepEqual(rowsIn("chats"), [second, first, "r-chat"]);
	});
	await page.loaded();
	return { page, mac, vps, change, atlas, maps, names, routes, tiles, first, second };
}

it("hides what is under a heading and shows it again, each on its own, by pointer and keys", async () => {
	const { page, atlas, first, second } = await world();
	const all = rowsIn("projects");
	assert.deepEqual([isOpen("projects"), isOpen("chats")], ["true", "true"], "open at first");
	assert.deepEqual([count("projects"), mark("projects")], ["", undefined], "an open one says nothing more");
	const before = page.calls.log.length;
	await press(page, "projects");
	assert.deepEqual([rowsIn("projects"), rowsIn("chats").length], [[], 3]);
	assert.equal(section("projects").querySelectorAll("[data-older-list]").length, 0);
	// Atlas, Maps in it, and Docs.
	assert.equal(count("projects"), "3");
	await press(page, "chats");
	assert.deepEqual([rowsIn("chats"), count("chats")], [[], "3"]);
	await page.loaded();
	assert.deepEqual(page.calls.log.slice(before), [], "nothing is read or changed for it");
	// Still headings, which name their sections.
	page.screen.getByRole("heading", { name: /^Projects/, level: 2 });
	page.screen.getByRole("region", { name: "Chats" });
	// Remembered: the sidebar drawn anew has them folded.
	page.render(null);
	page.render(<Page />);
	await waitFor(() => assert.equal(count("projects"), "3"));
	assert.deepEqual([rowsIn("projects"), rowsIn("chats")], [[], []]);
	await page.loaded();
	fold("projects").focus();
	await page.user.keyboard("{Enter}");
	await waitFor(() => assert.deepEqual(rowsIn("projects"), all));
	assert.ok(document.activeElement === fold("projects"));
	assert.deepEqual(rowsIn("chats"), []);
	fold("chats").focus();
	await page.user.keyboard(" ");
	await waitFor(() => assert.deepEqual(rowsIn("chats"), [second, first, "r-chat"]));
	// A project's own fold is as it was.
	await page.user.click(page.screen.getByRole("button", { name: "Hide what is in Atlas" }));
	await waitFor(() => assert.deepEqual(rowsIn("projects"), [atlas, "p-docs", "r-docs"]));
	await press(page, "projects");
	await press(page, "projects");
	assert.deepEqual(rowsIn("projects"), [atlas, "p-docs", "r-docs"]);
	await page.loaded();
});

it("keeps its menu while folded", async () => {
	const { page } = await world();
	await press(page, "projects");
	await page.user.click(page.screen.getByRole("button", { name: "Menu of Projects" }));
	await page.screen.findByRole("menuitem", { name: "Machines…" });
	assert.deepEqual([isOpen("projects"), rowsIn("projects")], ["false", []]);
	await page.loaded();
});

it("says while folded what goes on inside, what matters most first, and counts what comes", async () => {
	const { page, mac, change, routes, names, first } = await world();
	await press(page, "projects");
	await press(page, "chats");
	assert.deepEqual([mark("projects"), mark("chats")], [undefined, undefined]);
	await setMark(page.person, names, ReadAt.name, 1);
	await facts(names, { answeredAt: 1_000 });
	await waitFor(() => assert.equal(mark("projects"), "unread"));
	// On another machine's Pi, which is read again on a return to the page.
	await change({
		sessions: [{ id: "r-docs", name: "Far docs", parent: "p-docs", touchedAt: "1", status: "working" }],
		projects: [{ id: "p-docs", name: "Docs", folder: "/srv/docs" }],
		server: "other-pi",
		root: "other-root",
	});
	window.dispatchEvent(new Event("focus"));
	await waitFor(() => assert.deepEqual([mark("projects"), count("chats")], ["working", "2"]));
	await facts(names, { attention: "failed" });
	await waitFor(() => assert.equal(mark("projects"), "failed"));
	// In a project inside another.
	await ask(routes, "Which tiles?");
	await waitFor(() => assert.equal(mark("projects"), "asks"));
	page.screen.getByRole("button", { name: "Projects A session waits for you 3" });
	assert.equal(mark("chats"), undefined, "each says its own");
	await session(page, page.pi, "Third chat", mac);
	await waitFor(() => assert.equal(count("chats"), "3"));
	await facts(first, { attention: "working" });
	await waitFor(() => assert.equal(mark("chats"), "working"));
	assert.deepEqual([rowsIn("projects"), rowsIn("chats")], [[], []]);
	await page.loaded();
});

it("leaves a snoozed chat out of its count, and marks the one that is back", async () => {
	const { page, first } = await world();
	await press(page, "chats");
	const terms = { kind: "until", at: Date.now(), until: 0, answered: 0 };
	await setMark(page.person, first, SnoozeTerms.name, JSON.stringify(terms));
	await setMark(page.person, first, "edgardo.machines.snoozed", true);
	await waitFor(() => assert.deepEqual([count("chats"), mark("chats")], ["2", undefined]));
	assert.ok(document.querySelector('[data-snoozed-count="1"]') !== null, "Snoozed stays, below");
	await facts(first, { answeredAt: 5_000 });
	await waitFor(() => assert.deepEqual([count("chats"), mark("chats")], ["3", "back"]));
	assert.deepEqual(rowsIn("chats"), []);
	await press(page, "chats");
	assert.equal(rowsIn("chats")[0], first);
	assert.ok(section("chats").querySelector("[data-snooze-back]") !== null);
	await page.loaded();
});

it("keeps the chat on screen in sight, and only that one", async () => {
	const { page, first, second } = await world();
	await at(page, first);
	await press(page, "chats");
	assert.deepEqual([rowsIn("chats"), count("chats")], [[first], "3"]);
	await at(page, second);
	await waitFor(() => assert.deepEqual(rowsIn("chats"), [second]));
	navigate(CODING);
	await waitFor(() => assert.deepEqual(rowsIn("chats"), []));
	await page.loaded();
});

it("keeps what is on screen of a project in sight, in its projects, without the rest of them", async () => {
	const { page, atlas, maps, routes, names } = await world();
	// Also where the project itself is folded.
	await page.user.click(page.screen.getByRole("button", { name: "Hide what is in Maps" }));
	await at(page, routes);
	await press(page, "projects");
	await waitFor(() => assert.deepEqual(rowsIn("projects"), [atlas, maps, routes]));
	assert.equal(section("projects").querySelectorAll("[data-coding-fold], [data-older-list]").length, 0);
	await at(page, names);
	await waitFor(() => assert.deepEqual(rowsIn("projects"), [atlas, names]));
	// The project's own screen, where its next session starts.
	navigate(homePath(["~new", maps], CodingApp));
	await waitFor(() => assert.deepEqual(rowsIn("projects"), [atlas, maps]));
	navigate(CODING);
	await waitFor(() => assert.deepEqual(rowsIn("projects"), []));
	await page.loaded();
	// Unfolded, all is as it was left.
	await press(page, "projects");
	assert.ok(!rowsIn("projects").includes(routes));
	page.screen.getByRole("button", { name: "Show what is in Maps" });
	await page.loaded();
});

it("keeps another machine's session in sight while its panel shows it", async () => {
	const { page, vps, names, atlas } = await world();
	await press(page, "projects");
	await press(page, "chats");
	const show = (id: string) =>
		openModalRoute(RemotePlace, remoteRoute.format({ kind: "session", root: page.pi, machine: vps, id }));
	show("r-docs");
	await waitFor(() => assert.deepEqual(rowsIn("projects"), ["p-docs", "r-docs"]));
	assert.equal(section("projects").querySelectorAll('[aria-label^="Hide what"]').length, 0);
	assert.deepEqual(rowsIn("chats"), []);
	closeModalRoute();
	await waitFor(() => assert.deepEqual(rowsIn("projects"), []));
	// The panel stands over the page's own session: both are on screen.
	await at(page, names);
	await waitFor(() => assert.deepEqual(rowsIn("projects"), [atlas, names]));
	show("r-chat");
	await waitFor(() => assert.deepEqual(rowsIn("chats"), ["r-chat"]));
	assert.deepEqual(rowsIn("projects"), [atlas, names]);
	await page.loaded();
});

it("folds an empty heading, and leaves the groups of the machines as they were", async () => {
	const page = await open();
	page.render(<Page />);
	await page.screen.findByText("No projects yet");
	await press(page, "projects");
	assert.equal(count("projects"), "0");
	assert.ok(page.screen.queryByText("No projects yet") === null);
	await page.loaded();
	await prefer(page.person, "edgardo.machines.by-machine", true);
	await waitFor(() => assert.ok(document.querySelector('[data-machine="This device"]') !== null));
	assert.equal(document.querySelectorAll("[data-section-fold]").length, 0);
	await page.loaded();
});
