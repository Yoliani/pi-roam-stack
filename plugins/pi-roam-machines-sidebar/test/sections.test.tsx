// Projects and Chats in the real coding app's sidebar, on a real server with another machine of the test's own.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT,
	defineFacet,
	type PiRoamPrincipal,
	type PluginFacet,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { Components, componentOf, PageView, plugin, useHostedRoute, usePageView } from "@earendil-works/pi-roam/v1/web";
import { closeModalRoute, useModalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import type { LocationCommandProps } from "@earendil-works/pi-roam/v1/web/sessions";
import { waitFor, within } from "@testing-library/dom";
import { MachineActions } from "../machine-actions.ts";
import { messages } from "../messages.ts";
import { Restores } from "../older.tsx";
import { RemoteSessions } from "../remote.ts";
import { forgetLists, readAgain } from "../remote-list.ts";
import { look } from "./look.ts";
import { archive, folder, isArchived, model, prefer, removeThing, repository, stored } from "./world.node.ts";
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

const inSection = (name: string) =>
	[
		...document.querySelectorAll(
			`[data-sidebar-section="${name}"] :is([data-machine-session], [data-remote-session], [data-machine-place], [data-remote-project])`,
		),
	].map(
		(row) =>
			row.getAttribute("data-machine-session") ??
			row.getAttribute("data-remote-session") ??
			row.getAttribute("data-machine-place") ??
			row.getAttribute("data-remote-project"),
	);
const labelOf = (id: string) =>
	document
		.querySelector(`[data-machine-session="${id}"], [data-remote-session="${id}"]`)
		?.querySelector("[data-on-machine]")
		?.getAttribute("data-on-machine");
const open = () => componentPage({ as: "owner", address: CODING, builtIns: SIDEBAR, facets: [look] });
const ago = (minutes: number) => String(Date.now() - minutes * 60_000);

async function world(page: ComponentPage) {
	const mac = await thisDevice(page);
	const shop = await project(page, "Shop", mac, await repository("shop", "git@h.io:ana/shop.git"));
	const { machine: vps } = await otherMachine(page, "vps", {
		sessions: [
			{ id: "r-chat", name: "Far chat", touchedAt: ago(-5) },
			{ id: "r-shop", name: "Far cart", parent: "p-shop", touchedAt: ago(-5), status: "failed" },
			{ id: "r-old", name: "Far old chat", touchedAt: ago(600) },
		],
		projects: [
			{ id: "p-shop", name: "webshop", folder: "/srv/shop", repo: "h.io/ana/shop" },
			{ id: "p-docs", name: "Docs", folder: "/srv/docs" },
		],
		server: "other-pi",
		root: "other-root",
	});
	const cart = await session(page, shop, "Fix cart", mac);
	const near = await session(page, page.pi, "Near chat", mac);
	const away = await session(page, page.pi, "Runs there", vps);
	return { mac, vps, shop, cart, near, away };
}

it("shows a project of several machines once, with its sessions of each, and every other session as a chat", async () => {
	const page = await open();
	const { shop, cart, near, away } = await world(page);
	page.render(<Page />);
	await waitFor(() => {
		// By name: Docs, only there, then Shop from both, newest first inside.
		assert.deepEqual(inSection("projects"), ["p-docs", shop, "r-shop", cart]);
		assert.deepEqual(inSection("chats"), ["r-chat", away, near, "r-old"]);
	});
	// Each session says its machine, those of this device too.
	await waitFor(() =>
		assert.deepEqual([cart, near, away, "r-shop", "r-chat"].map(labelOf), [
			"This device",
			"This device",
			"vps",
			"vps",
			"vps",
		]),
	);
	// Its state sign stands at its start; a session of another Pi has no words for it in its one line.
	assert.ok(
		document.querySelector('[data-remote-session="r-shop"] [data-session-mark="failed"]') !== null,
		"the failed mark",
	);
	// Neither the usual tree nor a line for it.
	assert.equal(document.querySelector("[data-coding-places]")?.checkVisibility(), false);
	assert.ok(page.screen.queryByRole("button", { name: "All places" }) === null);
	await page.loaded();
});

it("puts a project apart and joins it again from its menu's window, for that person", async () => {
	const page = await open();
	const { shop, cart } = await world(page);
	page.render(<Page />);
	await waitFor(() => assert.deepEqual(inSection("projects"), ["p-docs", shop, "r-shop", cart]));
	const link = await page.screen.findByRole("link", { name: /^Shop/ });
	await page.loaded();
	link.focus();
	await page.user.keyboard("{Shift>}{F10}{/Shift}");
	await page.user.click(await page.screen.findByRole("menuitem", { name: "Machines and folders…" }));
	await page.screen.findByText("/srv/shop");
	await page.loaded();
	const there = document.querySelector('[data-project-member="p-shop"]');
	await page.user.click(
		page.screen.getAllByRole("button", { name: "Put apart" }).find((each) => there?.contains(each))!,
	);
	await waitFor(() => assert.deepEqual(inSection("projects"), ["p-docs", shop, cart, "p-shop", "r-shop"]));
	await page.screen.findByText("This project is in one place.");
	await page.loaded();
	await page.user.click(page.screen.getByRole("button", { name: /^Same project as/ }));
	await page.user.click(await page.screen.findByRole("menuitemradio", { name: "webshop" }));
	await waitFor(() => assert.deepEqual(inSection("projects"), ["p-docs", shop, "r-shop", cart]));
});

it("keeps what it knows of a machine that can't be read, and says so", async () => {
	const page = await open();
	const mac = await thisDevice(page);
	await otherMachine(page, "vps", { sessions: [], projects: [], why: "No Pi data on this machine." });
	const near = await session(page, page.pi, "Near chat", mac);
	page.render(<Page />);
	await page.screen.findByText("vps's Pi can't be read now");
	assert.deepEqual(inSection("chats"), [near]);
	await page.loaded();
});

it("lists an offline machine's sessions after a reload, until the machine is removed", async () => {
	const page = await open();
	const { machine, change } = await otherMachine(page, "vps", {
		sessions: [{ id: "far", name: "Far chat", touchedAt: ago(5) }],
		projects: [],
	});
	const last = async () =>
		(await page.host.get(RemoteSessions, { workspace: page.pi, machine }, BACKGROUND_CONTEXT)).last(
			{},
			BACKGROUND_CONTEXT,
		);
	page.render(<Page />);
	await waitFor(() => assert.deepEqual(inSection("chats"), ["far"]));
	assert.equal((await last())?.sessions[0]?.name, "Far chat");
	await page.loaded();
	page.render(null);
	forgetLists();
	await change({ sessions: [], projects: [], why: "Connection timed out." });
	page.render(<Page />);
	await waitFor(() => assert.deepEqual(inSection("chats"), ["far"]));
	await waitFor(() =>
		assert.equal(document.querySelector('[data-remote-session="far"] [data-on-machine]')?.textContent, "vps offline"),
	);
	await page.loaded();
	await removeThing(machine);
	await waitFor(async () => assert.equal(await stored(machine), null));
	await waitFor(() => assert.deepEqual(inSection("chats"), []));
});

it("keeps each machine's settings, new project and other plugins' items in one window", async () => {
	const ran: string[][] = [];
	const other: PluginFacet<PiRoamPrincipal> = {
		name: "edgardo.other",
		facet: defineFacet((_host, self) => {
			self.contribute(MachineActions, [
				{
					id: "tidy",
					order: 1,
					title: messages.message("fewer"),
					run: ({ sessions }) => void ran.push([...sessions]),
				},
			]);
		}),
	};
	const page = await componentPage({ as: "owner", address: CODING, builtIns: SIDEBAR, facets: [look, other] });
	const { away, vps } = await world(page);
	page.render(<Page />);
	await page.user.click(await page.screen.findByRole("button", { name: "Menu of Projects" }));
	await page.user.click(await page.screen.findByRole("menuitem", { name: "Machines…" }));
	await waitFor(() => assert.ok(document.querySelector('[data-machine-row="vps"]') !== null));
	const row = within(document.querySelector<HTMLElement>('[data-machine-row="vps"]')!);
	await page.loaded();
	assert.ok(row.getByRole("link", { name: "Settings" }).getAttribute("href")?.includes(vps));
	row.getByRole("button", { name: "New project…" });
	await page.user.click(row.getByRole("button", { name: "Show fewer" }));
	await waitFor(() => assert.deepEqual(ran, [[away]]));
	await page.loaded();
});

it("brings the usual tree back where the person wants it", async () => {
	const page = await open();
	await prefer(page.person, "edgardo.machines.all-places", true);
	await project(page, "Shop", await thisDevice(page), await folder("shop"));
	page.render(<Page />);
	const line = await page.screen.findByRole("button", { name: "All places" });
	await waitFor(() => assert.equal(document.querySelector("[data-coding-places]")?.checkVisibility(), false));
	await page.loaded();
	await page.user.click(line);
	await waitFor(() => assert.equal(document.querySelector("[data-coding-places]")?.checkVisibility(), true));
	await page.loaded();
});

const makes = (page: ComponentPage) => page.calls.log.filter(({ method }) => method === "makeWorkspace");
const asPlace = (session: string) => session as WorkspaceId;

it("folds the settled and the archived of every machine in one line each, and restores one with a press", async () => {
	const page = await open();
	const mac = await thisDevice(page);
	const shop = await project(page, "Shop", mac, await folder("shop"));
	const old = asPlace(await session(page, shop, "Old cart", mac));
	const gone = asPlace(await session(page, page.pi, "Gone chat", mac));
	const docs = await project(page, "Docs", mac, await folder("docs"));
	await archive(old, shop);
	await archive(gone, page.pi);
	await archive(docs, page.pi);
	await otherMachine(page, "vps", {
		sessions: Array.from({ length: 9 }, (_, index) => ({
			id: `r${index}`,
			name: `Far ${index}`,
			touchedAt: ago(index),
		})),
		projects: [],
		archived: [{ id: "ra", name: "Far gone", archivedAt: ago(5) }],
	});
	page.render(<Page />);
	// Three of nine settled, one archived here, one there.
	const fold = await page.screen.findByRole("button", { name: "5 older" });
	assert.deepEqual(inSection("chats"), ["r0", "r1", "r2", "r3", "r4", "r5"]);
	await page.screen.findByRole("button", { name: "1 older" });
	await page.screen.findByRole("button", { name: "1 archived" });
	await page.loaded();
	await page.user.click(fold);
	await waitFor(() => assert.equal(inSection("chats").length, 9));
	assert.equal(
		document.querySelector('[data-archived="ra"] [data-on-machine]')?.getAttribute("data-on-machine"),
		"vps",
	);
	// Pi doesn't say where an archived one of its own worked: no label, not a guess.
	const goneRow = document.querySelector(`[data-archived="${gone}"]`);
	assert.ok(goneRow !== null && goneRow.querySelector("[data-on-machine]") === null);
	// That Pi can't be reached from here: it says so.
	await page.user.click(document.querySelector('[data-archived="ra"]')!);
	await page.screen.findByText(/^It can't be restored from here/);
	await page.user.click(document.querySelector(`[data-archived="${gone}"]`)!);
	await waitFor(() => assert.ok(location.pathname.endsWith(gone)));
	assert.equal(await isArchived(gone), false);
	assert.equal(await isArchived(old), true);
	await waitFor(() => assert.ok(inSection("chats").includes(gone)));
	// Restored, it says where it works.
	await waitFor(() => assert.equal(labelOf(gone), "This device"));
	await page.loaded();
});

it("restores a session in the Pi around it, once", async () => {
	const page = await open();
	const gone = asPlace(await session(page, page.pi, "Gone", await thisDevice(page)));
	await archive(gone, page.pi);
	let done = 0;
	page.render(<Restores onDone={() => void done++} parent={page.pi} session={gone} />);
	await waitFor(() => assert.equal(done, 1));
	assert.equal(await isArchived(gone), false);
	assert.equal(page.calls.log.filter(({ method }) => method === "archiveWorkspace").length, 1);
});

/** Opens New's choice of a project from its start screen, and types `words` there. */
async function choose(page: ComponentPage, words: string): Promise<void> {
	await page.screen.findByRole("button", { name: "New" });
	await page.loaded();
	await page.user.click(page.screen.getByRole("button", { name: "New" }));
	await waitFor(() => assert.ok(document.querySelector("button[data-coding-where]") !== null));
	await page.loaded();
	await page.user.click(document.querySelector("button[data-coding-where]")!);
	const field = await page.screen.findByRole("combobox");
	await page.loaded();
	if (words !== "") await page.user.type(field, words);
}
const options = () => found().map(({ textContent }) => textContent ?? "");
const found = () => [...document.querySelectorAll<HTMLElement>("[role=option]")];
const pick = async (page: ComponentPage, words: RegExp) => {
	await waitFor(() => assert.ok(found().some(({ textContent }) => words.test(textContent ?? ""))));
	await page.loaded();
	await page.user.click(found().find(({ textContent }) => words.test(textContent ?? ""))!);
};

it("makes sessions of one project on two machines from New alone, in one row", async () => {
	const page = await open();
	const mac = await thisDevice(page);
	await model(page.pi, page.person);
	const garden = await project(page, "Garden", mac, await folder("garden"));
	const there = {
		projects: [{ id: "p-garden", name: "Garden", folder: "/Users/ana/work/garden" }],
		server: "mini-pi",
		root: "mini-root",
	};
	const { machine: mini, change } = await otherMachine(page, "studio-mini", { ...there, sessions: [] });
	await otherMachine(page, "Attic", { sessions: [], projects: [{ id: "p-attic", name: "Garden tools" }] });
	page.render(<Page />);
	await waitFor(() => assert.deepEqual(inSection("projects").slice(0, 1), [garden]));

	// Here: this Pi's own choice, its own composer.
	await choose(page, "garden");
	await waitFor(() => assert.equal(options().length, 3));
	assert.match(options()[0]!, /^Garden$/);
	assert.ok(
		options().some((words) => words.startsWith("Garden · studio-mini") && words.includes("/Users/ana/work/garden")),
	);
	await pick(page, /^Garden$/);
	await waitFor(() =>
		assert.equal(document.querySelector("[data-coding-where]")?.getAttribute("data-coding-where"), garden),
	);
	const field = document.querySelector<HTMLElement>(
		"[data-coding-start-composer] [contenteditable], [data-coding-start-composer] textarea",
	);
	await page.loaded();
	await page.user.type(field!, "Fix the score");
	await page.user.keyboard("{Enter}");
	await waitFor(() => assert.equal(makes(page).length, 1));
	assert.deepEqual(makes(page)[0]?.params, { workspace: garden });
	const [own] = await waitFor(async () => {
		const rows = await page.things.children(garden);
		assert.equal(rows.length, 1);
		return rows;
	});
	await waitFor(() => assert.deepEqual(inSection("projects").slice(0, 2), [garden, own!.workspace]));

	// On the studio-mini: that Pi's start screen, in its project.
	await choose(page, "studio-mini");
	await pick(page, /^Garden · studio-mini/);
	await waitFor(() => assert.ok(decodeURIComponent(location.search).includes(`/${mini}/p-garden`)));
	await waitFor(() => assert.equal(document.querySelector("[data-start-machine]")?.textContent, "studio-mini"));
	assert.equal(makes(page).length, 1, "nothing is made in this Pi for it");
	// What is made there, that Pi then lists: the test's machine says it.
	await change({
		...there,
		sessions: [{ id: "r-garden", name: "New levels", parent: "p-garden", touchedAt: ago(-5) }],
	});
	await readAgain(mini);
	await waitFor(() => assert.deepEqual(inSection("projects").slice(0, 3), [garden, "r-garden", own!.workspace]));
	// Each says its machine, this device's too.
	await waitFor(() =>
		assert.deepEqual([labelOf("r-garden"), labelOf(own!.workspace)], ["studio-mini", "This device"]),
	);
	await page.loaded();
});

it("offers what can't be opened now as such, and nothing in lists that are no choice of a project", async () => {
	const page = await open();
	const { change } = await otherMachine(page, "Attic", {
		sessions: [],
		projects: [{ id: "p", name: "Garden" }],
		root: "r",
	});
	page.render(<Page />);
	await waitFor(() => assert.deepEqual(inSection("projects"), ["p"]));
	const attic = () => found().find(({ textContent }) => textContent?.startsWith("Garden · Attic"));
	await choose(page, "");
	await waitFor(() => assert.match(attic()?.textContent ?? "", /not signed in to Radius/));
	assert.equal(attic()?.getAttribute("aria-disabled"), "true");
	await change({ sessions: [], projects: [], why: "Connection timed out." });
	window.dispatchEvent(new Event("focus"));
	await waitFor(() => assert.match(attic()?.textContent ?? "", /Offline/));
	// No project: the location page, whose groups are left as they are.
	await pick(page, /^No project/);
	await waitFor(() => assert.ok(options().some((words) => words.includes("Scratch folder"))));
	assert.ok(attic() === undefined);
	await page.loaded();
});

it("starts a chat on another machine from New, by its location", async () => {
	const page = await open();
	const { vps } = await world(page);
	page.render(<Page />);
	await waitFor(() => assert.ok(inSection("chats").includes("r-chat")));
	await choose(page, "");
	await pick(page, /^No project/);
	await pick(page, /^vps/);
	await pick(page, /Scratch folder/);
	await waitFor(() => assert.ok(decodeURIComponent(location.search).includes(`/${vps}/root`)));
	assert.deepEqual(makes(page), []);
	await page.loaded();
});

it("tells another plugin's component where New will work, and a pick there goes the same way", async () => {
	const told: LocationCommandProps[] = [];
	const StartLocation = plugin("edgardo.machines").component<LocationCommandProps>("start-location");
	const other: PluginFacet<PiRoamPrincipal> = {
		name: "test.start-location",
		facet: defineFacet((_, self) => {
			const Told = (props: LocationCommandProps) => {
				told.push(props);
				return <i data-told="" />;
			};
			self.contribute(Components, [componentOf(StartLocation, Told)]);
		}),
	};
	const page = await componentPage({ as: "owner", address: CODING, builtIns: SIDEBAR, facets: [look, other] });
	const { mac, vps } = await world(page);
	page.render(<Page />);
	await waitFor(() => assert.ok(inSection("chats").includes("r-chat")));
	await page.user.click(await page.screen.findByRole("button", { name: "New" }));
	const now = () => {
		const last = told.at(-1);
		assert.ok(last?.kind === "start");
		return last;
	};
	await waitFor(() => assert.equal(now().value, null));
	assert.equal(now().workspace, page.pi);
	assert.equal(document.querySelectorAll("[data-coding-start-composer] [data-told]").length, 1);
	await page.loaded();
	// This device: New's own choice, which it then tells.
	const here = { kind: "folder", location: { machine: mac, folder: ids.folder(await folder("here")) } } as const;
	now().onChange(here);
	await waitFor(() => assert.deepEqual(now().value, here));
	// Another machine: that machine's Pi, in the folder, and New here stays as it was.
	now().onChange({ kind: "folder", location: { machine: vps, folder: ids.folder("/srv/docs") } });
	await waitFor(() => assert.ok(decodeURIComponent(location.search).includes(`/${vps}/`)));
	assert.ok(decodeURIComponent(location.search).includes("/srv/docs"), location.search);
	assert.deepEqual(makes(page), []);
	await page.loaded();
	assert.deepEqual(page.errors, []);
});

it("shows and logs nothing where no plugin gives that component", async () => {
	const page = await open();
	await world(page);
	page.render(<Page />);
	await waitFor(() => assert.ok(inSection("chats").includes("r-chat")));
	await page.user.click(await page.screen.findByRole("button", { name: "New" }));
	await waitFor(() => assert.ok(document.querySelector("[data-coding-start-places]") !== null));
	await page.loaded();
	// The sentence has the app's own parts alone.
	const places = document.querySelector("[data-coding-start-places]")!;
	assert.deepEqual(
		[...places.children].filter((child) => child.textContent === "" && child.childElementCount === 0),
		[],
	);
	assert.deepEqual(page.errors, []);
});

it("has no plus at Projects, Chats or a project, and keeps the machines in the menus", async () => {
	const page = await open();
	await world(page);
	page.render(<Page />);
	await waitFor(() => assert.ok(inSection("projects").includes("p-docs")));
	const names = [...document.querySelectorAll("[data-sidebar-section] button")].map(
		(each) => each.getAttribute("aria-label") ?? "",
	);
	assert.deepEqual(
		names.filter((name) => /new/i.test(name)),
		[],
	);
	await page.loaded();
	await page.user.click(page.screen.getByRole("button", { name: "Menu of Chats" }));
	await page.screen.findByRole("menuitem", { name: "Machines…" });
	assert.equal(page.screen.getAllByRole("menuitem").length, 1);
	await page.loaded();
});

it("offers a new project on this device from New", async () => {
	const page = await open();
	await world(page);
	page.render(<Page />);
	await waitFor(() => assert.ok(inSection("projects").includes("p-docs")));
	await choose(page, "");
	await pick(page, /^New project/);
	// The app's own form, at the top of this Pi.
	const form = await page.screen.findByRole("dialog", { name: /^New in/ });
	await waitFor(() => assert.match(form.textContent ?? "", /Project.*Folder/));
	await page.loaded();
});
