// Projects inside projects in the real coding app's sidebar: Pi's own sub-projects, and those the person shows inside.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageView, useHostedRoute, usePageView } from "@earendil-works/pi-roam/v1/web";
import { closeModalRoute, useModalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { knownNow, tellKnown } from "../known.ts";
import { SubProjectSheet } from "../sub-project-sheet.tsx";
import { look } from "./look.ts";
import { archive, defaultsOf, folder, prefer, preferred, restore } from "./world.node.ts";
import { CODING, otherMachine, project, SIDEBAR, session, thisDevice } from "./world.ts";

const INSIDE = "edgardo.machines.inside";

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

/** Closes the window and waits until it is gone: while it goes, the page behind it is hidden from what looks by role. */
async function closeWindow(page: ComponentPage) {
	closeModalRoute();
	await waitFor(() => assert.equal(document.querySelectorAll("[role=dialog]").length, 0));
	await page.loaded();
}
const open = () => componentPage({ as: "owner", address: CODING, builtIns: SIDEBAR, facets: [look] });
const PROJECTS = "[data-machine-place], [data-remote-project]";
const idOf = (row: Element) =>
	row.getAttribute("data-machine-place") ??
	row.getAttribute("data-remote-project") ??
	row.getAttribute("data-machine-session") ??
	row.getAttribute("data-remote-session");
/** Every project and session of Projects in its order, each after the projects it is in: "atlas/maps". */
const tree = (under = '[data-sidebar-section="projects"]') =>
	[...document.querySelectorAll(`${under} :is(${PROJECTS}, [data-machine-session], [data-remote-session])`)].map(
		(row) => {
			const path: (string | null)[] = [];
			for (let at: Element | null | undefined = row; at != null; at = at.parentElement?.closest(PROJECTS))
				path.unshift(idOf(at));
			return path.join("/");
		},
	);
const rowOf = (id: string) => document.querySelector(`[data-machine-place="${id}"], [data-remote-project="${id}"]`);
const indentOf = (id: string) =>
	rowOf(id)!.querySelector("[data-coding-row-name], a > span")!.getBoundingClientRect().left;

/** Opens the menu of one of this Pi's own projects by the keyboard; answers its items. */
async function menuOf(page: ComponentPage, name: RegExp): Promise<(string | null)[]> {
	const link = await page.screen.findByRole("link", { name });
	await page.loaded();
	link.focus();
	await page.user.keyboard("{Shift>}{F10}{/Shift}");
	await page.screen.findByRole("menuitem", { name: "Icon, colour, description…" });
	return page.screen.getAllByRole("menuitem").map(({ textContent }) => textContent);
}
const press = async (page: ComponentPage, name: string) => {
	await page.screen.findByRole("menuitem", { name });
	// The menu may still grow and move.
	await page.loaded();
	await page.user.click(page.screen.getByRole("menuitem", { name }));
};
/** Picks `name` as what the project shows inside, in the window that is open. */
async function pickInside(page: ComponentPage, name: string) {
	await page.screen.findByText(/^Only your list changes/);
	await page.loaded();
	await page.user.click(document.querySelector("[data-project-inside]")!);
	await page.user.click(await page.screen.findByRole("menuitemradio", { name }));
}

it("draws Pi's own sub-projects inside their project, above its sessions, with one dot for all", async () => {
	const page = await open();
	const mac = await thisDevice(page);
	const atlas = await project(page, "Atlas", mac, await folder("atlas"));
	const tides = await project(page, "Tides", mac, await folder("tides"), atlas);
	const maps = await project(page, "Maps", mac, await folder("maps"), atlas);
	const icons = await project(page, "Icons", mac, await folder("icons"), maps);
	const plan = await session(page, atlas, "Plan", mac);
	const deep = await session(page, icons, "Draw", mac);
	page.render(<Page />);
	const all = [
		atlas,
		`${atlas}/${maps}`,
		`${atlas}/${maps}/${icons}`,
		`${atlas}/${maps}/${icons}/${deep}`,
		`${atlas}/${tides}`,
		`${atlas}/${plan}`,
	];
	await waitFor(() => assert.deepEqual(tree(), all));
	await page.loaded();
	const steps = [atlas, maps, icons].map(indentOf);
	// Design C's --c-indent: one step of 20 px per level.
	assert.ok(steps[1]! - steps[0]! >= 20 && steps[2]! - steps[1]! >= 20, steps.join());
	// Three levels are the most offered.
	assert.ok((await menuOf(page, /^Maps/)).includes("New sub-project…"));
	await page.user.keyboard("{Escape}");
	const items = await menuOf(page, /^Icons/);
	assert.ok(!items.includes("New sub-project…") && !items.includes("Show inside a project…"));
	await press(page, "A sub-project in Pi…");
	await page.screen.findByText(/^This is a sub-project of Atlas › Maps in Pi itself/);
	await closeWindow(page);

	await page.user.click(page.screen.getByRole("button", { name: "Hide what is in Atlas" }));
	await waitFor(() => assert.deepEqual(tree(), [atlas]));
	await page.user.click(page.screen.getByRole("button", { name: "Show what is in Atlas" }));
	await waitFor(() => assert.deepEqual(tree(), all));
	await page.user.click(page.screen.getByRole("button", { name: "Hide what is in Maps" }));
	await waitFor(() => assert.deepEqual(tree(), [atlas, `${atlas}/${maps}`, `${atlas}/${tides}`, `${atlas}/${plan}`]));
	await page.loaded();
});

it("shows a project of several machines inside another from its menu, changes nothing in Pi, and takes it out", async () => {
	const page = await open();
	const mac = await thisDevice(page);
	const atlas = await project(page, "Atlas", mac, await folder("atlas"));
	const maps = await project(page, "Maps", mac, await folder("maps"));
	await otherMachine(page, "mini", {
		sessions: [{ id: "far", name: "Far", parent: "r-maps", status: "failed", touchedAt: "1" }],
		projects: [
			{ id: "r-maps", name: "Maps", folder: "/srv/maps" },
			{ id: "r-notes", name: "Notes" },
		],
	});
	await prefer(page.person, "edgardo.machines.looks", [{ project: maps, icon: "icon:map", color: "teal" }]);
	page.render(<Page />);
	await waitFor(() => assert.deepEqual(tree(), [atlas, maps, `${maps}/far`, "r-notes"]));
	const plan = await session(page, maps, "Plan", mac);
	await waitFor(() => assert.ok(tree().includes(`${maps}/${plan}`)));
	/** All there is of it: in Pi its place, name, roles, things, folder and sessions; its icon; its machines and folders. */
	const allOfIt = async () => ({
		place: await page.things.workspace(maps),
		people: await page.things.rolesAt(maps),
		things: await page.things.placesIn(maps),
		defaults: await defaultsOf(maps),
		sessions: (await page.things.children(maps)).map(({ workspace, path }) => [workspace, path]),
		look: await preferred(page.person, "edgardo.machines.looks"),
		drawn: rowOf(maps)!.querySelector("[data-project-look]")?.outerHTML,
		joined: await preferred(page.person, "edgardo.machines.joined"),
		machines: knownNow().projects.find(([first]) => first!.id === maps),
	});
	await page.loaded();
	const before = await allOfIt();
	const calls = page.calls.log.length;
	const items = await menuOf(page, /^Maps/);
	assert.ok(items.includes("Show inside a project…") && !items.includes("Stop showing inside"));
	await press(page, "Show inside a project…");
	await pickInside(page, "Atlas");
	await waitFor(() =>
		assert.deepEqual(tree(), [
			atlas,
			`${atlas}/${maps}`,
			`${atlas}/${maps}/${plan}`,
			`${atlas}/${maps}/far`,
			"r-notes",
		]),
	);
	assert.ok(rowOf(maps)!.querySelector('[data-project-look="map"]') !== null);
	assert.deepEqual(await preferred(page.person, INSIDE), [
		{ project: maps, parents: [atlas] },
		{ project: "r-maps", parents: [atlas] },
	]);
	// The page wrote the preference and nothing else, and all of the project is as it was.
	const wrote = page.calls.log.slice(calls).map(({ method }) => method);
	assert.ok(wrote.includes("set"));
	assert.deepEqual(
		wrote.filter((each) => /^(move|make|rename|remove|archive|unset|hide|invite|set.)/i.test(each)),
		[],
	);
	assert.deepEqual(await allOfIt(), before);
	await closeWindow(page);
	// Folded, its dot tells of what is inside.
	await page.user.click(page.screen.getByRole("button", { name: "Hide what is in Atlas" }));
	await waitFor(() => assert.ok(rowOf(atlas)!.querySelector('[data-inside="failed"]') !== null));
	await page.user.click(page.screen.getByRole("button", { name: "Show what is in Atlas" }));
	// A circle isn't offered: Maps is all there is besides, and it stands in Atlas.
	await menuOf(page, /^Atlas/);
	await press(page, "Show inside a project…");
	await page.screen.findByText(/^Only your list changes/);
	await page.loaded();
	await page.user.click(document.querySelector("[data-project-inside]")!);
	await waitFor(() =>
		assert.deepEqual(
			page.screen.getAllByRole("menuitemradio").map(({ textContent }) => textContent),
			["No project", "Notes"],
		),
	);
	await page.user.keyboard("{Escape}");
	await closeWindow(page);
	await menuOf(page, /^Maps/);
	await press(page, "Stop showing inside");
	await waitFor(() => assert.deepEqual(tree(), [atlas, maps, `${maps}/${plan}`, `${maps}/far`, "r-notes"]));
	assert.deepEqual(await allOfIt(), before);
	await page.loaded();
});

it("shows another machine's project inside this Pi's, and says where that Pi has a sub-project of its own", async () => {
	const page = await open();
	const mac = await thisDevice(page);
	const atlas = await project(page, "Atlas", mac, await folder("atlas"));
	const tides = await project(page, "Tides", mac, await folder("tides"));
	await otherMachine(page, "mini", {
		sessions: [],
		projects: [
			{ id: "r-atlas", name: "Atlas" },
			{ id: "r-tides", name: "Tides", parent: "r-atlas" },
			{ id: "r-notes", name: "Notes" },
		],
	});
	page.render(<Page />);
	// At the top here, a sub-project there: one row, where that Pi has it.
	await waitFor(() => assert.deepEqual(tree(), [atlas, `${atlas}/${tides}`, "r-notes"]));
	await menuOf(page, /^Tides/);
	await press(page, "A sub-project in Pi…");
	await page.screen.findByText(/^On mini this is a sub-project of Atlas in Pi itself/);
	await closeWindow(page);
	await page.user.click(page.screen.getByRole("button", { name: "Menu of Notes" }));
	await press(page, "Show inside a project…");
	await pickInside(page, "Atlas › Tides");
	await waitFor(() => assert.deepEqual(tree(), [atlas, `${atlas}/${tides}`, `${atlas}/${tides}/r-notes`]));
	await closeWindow(page);
	await page.user.click(page.screen.getByRole("button", { name: "Menu of Notes" }));
	await press(page, "Stop showing inside");
	await waitFor(() => assert.deepEqual(tree(), [atlas, `${atlas}/${tides}`, "r-notes"]));
	await page.loaded();
});

it("keeps in sight what was shown inside a project that is archived, and puts it back once restored", async () => {
	const page = await open();
	const mac = await thisDevice(page);
	const atlas = await project(page, "Atlas", mac, await folder("atlas"));
	const maps = await project(page, "Maps", mac, await folder("maps"));
	const draw = await session(page, maps, "Draw", mac);
	await prefer(page.person, INSIDE, [{ project: maps, parents: [atlas] }]);
	page.render(<Page />);
	await waitFor(() => assert.deepEqual(tree(), [atlas, `${atlas}/${maps}`, `${atlas}/${maps}/${draw}`]));
	await archive(atlas, page.pi);
	await waitFor(() => assert.deepEqual(tree(), [maps, `${maps}/${draw}`]));
	await restore(atlas, page.pi);
	await waitFor(() => assert.deepEqual(tree(), [atlas, `${atlas}/${maps}`, `${atlas}/${maps}/${draw}`]));
	await page.loaded();
});

/** Fills in Pi's own form for a project, in the folder `at` of this device, and makes it. */
async function makeIn(page: ComponentPage, at: string): Promise<string> {
	await waitFor(() => assert.ok(document.querySelector("[data-coding-folder] button") !== null));
	await page.loaded();
	await page.user.click(document.querySelector("[data-coding-folder] button")!);
	const field = await page.screen.findByRole("combobox");
	await page.loaded();
	await page.user.type(field, at);
	await waitFor(() => {
		const use = [...document.querySelectorAll("[role=option]")].find((each) => each.textContent?.includes(at));
		assert.ok(use !== undefined && use.getAttribute("aria-disabled") !== "true");
	});
	await page.loaded();
	await page.user.click(
		[...document.querySelectorAll("[role=option]")].find((each) => each.textContent?.includes(at))!,
	);
	const name = at.split("/").at(-1)!;
	const before = location.pathname;
	await waitFor(() =>
		assert.ok(document.querySelector("[data-coding-folder]")?.textContent?.includes(`~/${name}`) === true),
	);
	await page.loaded();
	await page.user.click(page.screen.getByRole("button", { name: "Make" }));
	// It opens: the address names it.
	return waitFor(() => {
		const made = location.pathname.split("/").at(-1)!;
		assert.ok(location.pathname !== before && rowOf(made) !== null);
		return made;
	});
}

it("makes a sub-project in Pi where the project is, and one shown inside where it isn't", async () => {
	const page = await open();
	const mac = await thisDevice(page);
	const atlas = await project(page, "Atlas", mac, await folder("atlas"));
	await otherMachine(page, "mini", {
		sessions: [],
		projects: [{ id: "r-notes", name: "Notes" }],
		server: "s",
		root: "r",
	});
	await otherMachine(page, "attic", { sessions: [], projects: [] });
	page.render(<Page />);
	await waitFor(() => assert.deepEqual(tree(), [atlas, "r-notes"]));
	await menuOf(page, /^Atlas/);
	await press(page, "New sub-project…");
	await page.screen.findByRole("dialog", { name: "New sub-project in Atlas" });
	await page.loaded();
	const at = (name: string) => document.querySelector(`[data-sub-project-at="${name}"]`)?.textContent ?? "";
	assert.match(at("This device"), /Made in Atlas, in Pi itself/);
	assert.match(
		at("mini"),
		/Atlas isn't on this machine: made as a project of its own, which only you see inside Atlas/,
	);
	assert.match(at("attic"), /not signed in to Radius/);
	await page.user.click(page.screen.getByRole("button", { name: "Choose folder… This device" }));
	const maps = await makeIn(page, await folder("maps"));
	await waitFor(() => assert.deepEqual(tree(), [atlas, `${atlas}/${maps}`, "r-notes"]));
	assert.equal((await page.things.workspace(maps as typeof atlas))?.parent, atlas);
	assert.deepEqual(await preferred(page.person, INSIDE), []);

	// Notes is on mini alone: here it can only be shown inside.
	await page.loaded();
	await page.user.click(page.screen.getByRole("button", { name: "Menu of Notes" }));
	await press(page, "New sub-project…");
	await page.screen.findByRole("dialog", { name: "New sub-project in Notes" });
	await page.loaded();
	assert.match(at("mini"), /Made in Notes, in Pi itself/);
	await page.user.click(page.screen.getByRole("button", { name: "Choose folder… This device" }));
	const lists = await makeIn(page, await folder("lists"));
	await waitFor(() => assert.deepEqual(tree(), [atlas, `${atlas}/${maps}`, "r-notes", `r-notes/${lists}`]));
	assert.equal((await page.things.workspace(lists as typeof atlas))?.parent, page.pi);
	assert.deepEqual(await preferred(page.person, INSIDE), [{ project: lists, parents: ["r-notes"] }]);
	await page.loaded();
});

it("goes straight to the form with one machine, and waits for all to choose from after a reload", async () => {
	const page = await open();
	const mac = await thisDevice(page);
	const atlas = await project(page, "Atlas", mac, await folder("atlas"));
	page.render(<Page />);
	await waitFor(() => assert.deepEqual(tree(), [atlas]));
	await menuOf(page, /^Atlas/);
	await press(page, "New sub-project…");
	await page.screen.findByRole("dialog", { name: /^New in Atlas/ });
	await page.loaded();
	// One that comes meanwhile doesn't take the form away.
	await otherMachine(page, "mini", { sessions: [], projects: [] });
	await waitFor(() => assert.equal(knownNow().machines.size, 2));
	await page.loaded();
	page.screen.getByRole("dialog", { name: /^New in Atlas/ });
	await closeWindow(page);
	// In the middle of a reload the project is known and the machines aren't: no form yet, as there may be more than one.
	page.render(null);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-machines-ready]").length, 0));
	const all = knownNow();
	tellKnown({ ...all, machines: new Map() });
	let closed = 0;
	page.render(<SubProjectSheet close={() => void closed++} route={{ value: atlas } as never} />);
	await page.screen.findByRole("dialog", { name: "New sub-project in Atlas" });
	tellKnown(all);
	await waitFor(() => assert.ok(document.querySelector('[data-sub-project-at="mini"]') !== null));
	assert.equal(closed, 0);
	await page.loaded();
});

it("says in New what a project is inside, here and on other machines, and finds it by that", async () => {
	const page = await open();
	const mac = await thisDevice(page);
	const atlas = await project(page, "Atlas", mac, await folder("atlas"));
	await project(page, "Maps", mac, await folder("maps"), atlas);
	const tides = await project(page, "Tides", mac, await folder("tides"));
	await otherMachine(page, "mini", {
		sessions: [],
		projects: [{ id: "r-notes", name: "Notes", folder: "/srv/notes" }],
		server: "s",
		root: "r",
	});
	await prefer(page.person, INSIDE, [
		{ project: tides, parents: [atlas] },
		{ project: "r-notes", parents: [tides] },
	]);
	page.render(<Page />);
	await waitFor(() => assert.ok(tree().includes(`${atlas}/${tides}/r-notes`)));
	await page.loaded();
	await page.user.click(page.screen.getByRole("button", { name: "New" }));
	await waitFor(() => assert.ok(document.querySelector("button[data-coding-where]") !== null));
	await page.loaded();
	await page.user.click(document.querySelector("button[data-coding-where]")!);
	const options = () => [...document.querySelectorAll("[role=option]")].map(({ textContent }) => textContent ?? "");
	await waitFor(() => {
		const all = options();
		assert.ok(all.includes("MapsAtlas") && all.includes("TidesAtlas"), all.join(" | "));
		assert.ok(all.includes("Notes · miniAtlas › Tides · /srv/notes"), all.join(" | "));
	});
	await page.user.type(await page.screen.findByRole("combobox"), "atlas");
	await waitFor(() => {
		const all = options();
		assert.ok(all.includes("MapsAtlas") && all.some((each) => each.startsWith("Notes · mini")), all.join(" | "));
	});
	await page.loaded();
});

it("nests under each machine what is there, by both ways, and leaves Pi's own tree as Pi has it", async () => {
	const page = await open();
	await prefer(page.person, "edgardo.machines.by-machine", true);
	await prefer(page.person, "edgardo.machines.all-places", true);
	const mac = await thisDevice(page);
	const atlas = await project(page, "Atlas", mac, await folder("atlas"));
	const maps = await project(page, "Maps", mac, await folder("maps"), atlas);
	const tides = await project(page, "Tides", mac, await folder("tides"));
	await otherMachine(page, "mini", {
		sessions: [{ id: "far", name: "Far", parent: "r-b" }],
		projects: [
			{ id: "r-a", name: "Alone" },
			{ id: "r-b", name: "Below", parent: "r-a" },
			{ id: "r-c", name: "Charts" },
		],
	});
	await prefer(page.person, INSIDE, [
		{ project: tides, parents: [maps] },
		// Its parent isn't on that machine: it stands at the machine's top.
		{ project: "r-c", parents: [atlas] },
	]);
	page.render(<Page />);
	const under = (name: string) => tree(`[data-machine="${name}"]`);
	await waitFor(() =>
		assert.deepEqual(under("This device"), [atlas, `${atlas}/${maps}`, `${atlas}/${maps}/${tides}`]),
	);
	await waitFor(() => assert.deepEqual(under("mini"), ["r-a", "r-a/r-b", "r-a/r-b/far", "r-c"]));
	await page.loaded();
	await page.user.click(page.screen.getByRole("button", { name: "All places" }));
	const places = () =>
		[...document.querySelectorAll("[data-coding-places] [data-coding-row]")].map((row) =>
			row.getAttribute("data-coding-row"),
		);
	await waitFor(() =>
		assert.deepEqual(
			places()
				.filter((each) => each === tides || each === atlas)
				.toSorted(),
			[atlas, tides].toSorted(),
		),
	);
	await page.loaded();
});
