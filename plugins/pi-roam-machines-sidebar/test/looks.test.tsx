// A project's icon and colour in the real coding app's sidebar: chosen in its window, kept for the person, shown on every
// row that stands for it.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageView, useHostedRoute, usePageView } from "@earendil-works/pi-roam/v1/web";
import { closeModalRoute, useModalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { ICON_NAMES } from "../icons.tsx";
import { look } from "./look.ts";
import { another, folder, prefer, preferred, repository } from "./world.node.ts";
import { CODING, otherMachine, project, SIDEBAR, thisDevice } from "./world.ts";

const LOOKS = "edgardo.machines.looks";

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
const open = (address = CODING) => componentPage({ as: "owner", address, builtIns: SIDEBAR, facets: [look] });
/** What stands at `row`: its icon's name and colour; `folder`: Pi's own. */
function drawn(row: string, under = '[data-sidebar-section="projects"]'): string | undefined {
	const place = document.querySelector(
		`${under} :is([data-machine-place="${row}"], [data-remote-project="${row}"]) button[aria-expanded]`,
	);
	if (place === null) return undefined;
	const icon = place.querySelector("[data-project-look]");
	if (icon === null) return "folder";
	return [icon.getAttribute("data-project-look"), icon.getAttribute("data-project-tint")].filter(Boolean).join(" ");
}
const radio = (page: ComponentPage, name: string) => page.screen.getByRole("radio", { name });
const isChosen = (page: ComponentPage, name: string) => radio(page, name).getAttribute("aria-checked") === "true";

/** Opens the window of one of this Pi's own projects from its row's menu, by the keyboard. */
async function openWindow(page: ComponentPage, name: RegExp) {
	const link = await page.screen.findByRole("link", { name });
	await page.loaded();
	link.focus();
	await page.user.keyboard("{Shift>}{F10}{/Shift}");
	await page.screen.findAllByRole("menuitem");
	await page.loaded();
	await page.user.click(await page.screen.findByRole("menuitem", { name: "Icon, colour, description…" }));
	await waitFor(() => assert.ok(document.querySelector("[data-look-preview]") !== null));
	await page.loaded();
	// The closing menu gives the focus back to the row a moment later: typing before then would lose letters to it.
	for (let tries = 0; document.activeElement !== link && tries < 50; tries++)
		await new Promise((done) => setTimeout(done, 20));
}

/** Shop on this Pi and on vps, and Docs on vps alone. */
async function world(page: ComponentPage) {
	const mac = await thisDevice(page);
	const shop = await project(page, "Shop", mac, await repository("shop", "git@h.io:ana/shop.git"));
	await otherMachine(page, "vps", {
		sessions: [],
		projects: [
			{ id: "p-shop", name: "webshop", folder: "/srv/shop", repo: "h.io/ana/shop" },
			{ id: "p-docs", name: "Docs", folder: "/srv/docs" },
		],
		server: "other-pi",
		root: "other-root",
	});
	return { mac, shop };
}

it("sets an icon and a colour, each without the other, at once, and resets them", async () => {
	const page = await open();
	const shop = await project(page, "Shop", await thisDevice(page), await folder("shop"));
	page.render(<Page />);
	await waitFor(() => assert.equal(drawn(shop), "folder"));
	await openWindow(page, /^Shop/);
	page.screen.getByRole("dialog", { name: "Icon, colour, description of Shop" });
	assert.ok(isChosen(page, "No colour") && isChosen(page, "Folder"));
	assert.equal(page.screen.getByRole("button", { name: "Reset" }).hasAttribute("disabled"), true);

	await page.user.click(radio(page, "Teal"));
	await waitFor(() => assert.equal(drawn(shop), "folder teal"));
	await page.user.click(radio(page, "Rocket"));
	await waitFor(() => assert.equal(drawn(shop), "rocket-launch teal"));
	assert.ok(isChosen(page, "Teal") && isChosen(page, "Rocket"));
	await page.user.click(radio(page, "No colour"));
	await waitFor(() => assert.equal(drawn(shop), "rocket-launch"));
	await waitFor(async () =>
		assert.deepEqual(await preferred(page.person, LOOKS), [{ project: shop, icon: "icon:rocket-launch", color: "" }]),
	);
	await page.user.click(page.screen.getByRole("button", { name: "Reset" }));
	await waitFor(() => assert.equal(drawn(shop), "folder"));
	await waitFor(async () => assert.deepEqual(await preferred(page.person, LOOKS), []));
	await page.loaded();
});

it("keeps both when an icon and a colour are pressed one after the other without a pause", async () => {
	const page = await open();
	const shop = await project(page, "Shop", await thisDevice(page), await folder("shop"));
	page.render(<Page />);
	await waitFor(() => assert.equal(drawn(shop), "folder"));
	await openWindow(page, /^Shop/);
	radio(page, "Rocket").click();
	radio(page, "Teal").click();
	await waitFor(async () =>
		assert.deepEqual(await preferred(page.person, LOOKS), [
			{ project: shop, icon: "icon:rocket-launch", color: "teal" },
		]),
	);
	await page.loaded();
	assert.equal(drawn(shop), "rocket-launch teal");
});

// Known to fail now and then: 3 of about 24 runs of the whole suite, with other work on the Mac, ended with "buyzz" in the
// search after "zzz" was typed right after an icon was picked. Not seen in 52 whole runs that looked at the field's events
// or value after the typing, nor in 540 rounds of only this, 360 of them beside another file. The cause isn't known, nor
// whether a person could meet it.
it("finds icons by other words, takes an emoji or letters, and says what it can't take", async () => {
	const page = await open();
	const shop = await project(page, "Shop", await thisDevice(page), await folder("shop"));
	page.render(<Page />);
	await waitFor(() => assert.equal(drawn(shop), "folder"));
	await openWindow(page, /^Shop/);
	// The folder, and every icon.
	const icons = () => [...page.screen.getByRole("radiogroup", { name: "Icon" }).querySelectorAll("[role=radio]")];
	assert.equal(icons().length, ICON_NAMES.length + 1);
	assert.equal(new Set(icons().map((each) => each.getAttribute("aria-label"))).size, icons().length);
	const search = page.screen.getByRole("searchbox", { name: "Find an icon" });
	await page.user.type(search, "buy");
	await waitFor(() =>
		assert.deepEqual(
			icons().map((each) => each.getAttribute("aria-label")),
			["Shopping cart"],
		),
	);
	await page.user.click(icons()[0]!);
	await waitFor(() => assert.equal(drawn(shop), "shopping-cart"));
	await page.user.type(search, "zzz");
	await page.screen.findByText("No icon for “buyzzz”");

	const text = page.screen.getByRole("textbox", { name: "Emoji or letters" });
	await page.user.type(text, "🌱");
	await waitFor(() => assert.equal(drawn(shop), "🌱"));
	// The same field goes on: letters in place of the emoji.
	const field = () => page.screen.getByRole<HTMLInputElement>("textbox", { name: "Emoji or letters" });
	assert.ok(document.activeElement === field(), "the field keeps the focus while it is typed in");
	await page.user.keyboard("{Backspace}");
	await waitFor(() => assert.equal(drawn(shop), "folder"));
	await page.user.keyboard("Sh");
	await waitFor(() => assert.equal(drawn(shop), "Sh"));
	assert.equal(field().value, "Sh");
	await page.user.keyboard("{Backspace}{Backspace}!");
	await page.screen.findByText("Type an emoji, a letter or a digit.");
	await waitFor(() => assert.equal(drawn(shop), "folder"));
	await page.loaded();
});

it("has one tab stop for each choice, moved in by the arrows, which pick nothing", async () => {
	const page = await open();
	const shop = await project(page, "Shop", await thisDevice(page), await folder("shop"));
	page.render(<Page />);
	await waitFor(() => assert.equal(drawn(shop), "folder"));
	await openWindow(page, /^Shop/);
	assert.equal(document.querySelectorAll('[role=radio][tabindex="0"]').length, 2);
	radio(page, "No colour").focus();
	await page.user.keyboard("{ArrowRight}{ArrowRight}");
	assert.equal(document.activeElement?.getAttribute("aria-label"), "Orange");
	assert.equal(drawn(shop), "folder");
	await page.user.keyboard("{Enter}");
	await waitFor(() => assert.equal(drawn(shop), "folder orange"));
	radio(page, "Folder").focus();
	await page.user.keyboard("{ArrowDown}{ArrowUp}");
	assert.equal(document.activeElement?.getAttribute("aria-label"), "Folder");
	await page.user.keyboard("{End}");
	assert.equal(document.activeElement?.getAttribute("aria-label"), "Party");
	await page.loaded();
});

it("gives a joined project one look, which both keep once put apart", async () => {
	const page = await open();
	const { shop } = await world(page);
	page.render(<Page />);
	await waitFor(() =>
		assert.deepEqual([drawn(shop), drawn("p-shop"), drawn("p-docs")], ["folder", undefined, "folder"]),
	);
	await openWindow(page, /^Shop/);
	await page.user.click(radio(page, "Shop"));
	await waitFor(() => assert.equal(drawn(shop), "storefront"));
	await waitFor(async () => assert.equal((await preferred(page.person, LOOKS))?.length, 2));
	await closeWindow(page);
	const link = await page.screen.findByRole("link", { name: /^Shop/ });
	await page.loaded();
	link.focus();
	await page.user.keyboard("{Shift>}{F10}{/Shift}");
	await page.screen.findAllByRole("menuitem");
	await page.loaded();
	await page.user.click(await page.screen.findByRole("menuitem", { name: "Machines and folders…" }));
	await page.screen.findByText("/srv/shop");
	await page.loaded();
	const there = document.querySelector('[data-project-member="p-shop"]');
	await page.user.click(
		page.screen.getAllByRole("button", { name: "Put apart" }).find((each) => there?.contains(each))!,
	);
	await waitFor(() => assert.deepEqual([drawn(shop), drawn("p-shop")], ["storefront", "storefront"]));
	await page.loaded();
});

it("keeps the look of each when two are joined, and gives it to one without when they part", async () => {
	const page = await open();
	const { shop } = await world(page);
	// The other machine's alone has one, from before the two were one.
	await prefer(page.person, LOOKS, [{ project: "p-shop", icon: "icon:eco", color: "green" }]);
	page.render(<Page />);
	await waitFor(() => assert.equal(drawn(shop), "eco green"));
	await prefer(page.person, LOOKS, [
		{ project: "p-shop", icon: "icon:eco", color: "green" },
		{ project: shop, icon: "icon:storefront", color: "" },
	]);
	await waitFor(() => assert.equal(drawn(shop), "storefront"));
	await prefer(page.person, "edgardo.machines.joined", [{ project: "p-shop", group: "" }]);
	await waitFor(() => assert.deepEqual([drawn(shop), drawn("p-shop")], ["storefront", "eco green"]));
	await page.loaded();
});

it("gives a project of another machine's Pi a look from its own menu, and shows it in New", async () => {
	const page = await open();
	await world(page);
	page.render(<Page />);
	await waitFor(() => assert.equal(drawn("p-docs"), "folder"));
	await page.loaded();
	await page.user.click(await page.screen.findByRole("button", { name: "Menu of Docs" }));
	await page.screen.findByRole("menuitem", { name: "Machines and folders…" });
	await page.user.click(page.screen.getByRole("menuitem", { name: "Icon, colour, description…" }));
	await page.screen.findByRole("dialog", { name: "Icon, colour, description of Docs" });
	await page.loaded();
	await page.user.click(radio(page, "Book"));
	await page.user.click(radio(page, "Purple"));
	await waitFor(() => assert.equal(drawn("p-docs"), "menu-book purple"));
	await closeWindow(page);
	await page.user.click(page.screen.getByRole("button", { name: "New" }));
	await waitFor(() => assert.ok(document.querySelector("button[data-coding-where]") !== null));
	await page.loaded();
	await page.user.click(document.querySelector("button[data-coding-where]")!);
	const icon = (words: RegExp) =>
		[...document.querySelectorAll("[role=option]")]
			.find((each) => words.test(each.textContent ?? ""))
			?.querySelector("[data-project-look]")
			?.getAttribute("data-project-look");
	await waitFor(() => assert.equal(icon(/^Docs · vps/), "menu-book"));
	await page.loaded();
});

it("shows this Pi's own looks in New, where the project chosen keeps its check mark", async () => {
	const page = await open();
	const shop = await project(page, "Shop", await thisDevice(page), await folder("shop"));
	await prefer(page.person, LOOKS, [{ project: shop, icon: "icon:storefront", color: "blue" }]);
	page.render(<Page />);
	await waitFor(() => assert.equal(drawn(shop), "storefront blue"));
	await page.loaded();
	const choose = async () => {
		await waitFor(() => assert.ok(document.querySelector("button[data-coding-where]") !== null));
		await page.loaded();
		await page.user.click(document.querySelector("button[data-coding-where]")!);
		await waitFor(() => assert.ok(option() !== undefined));
		await page.loaded();
	};
	const option = () =>
		[...document.querySelectorAll<HTMLElement>("[role=option]")].find((each) => each.textContent?.startsWith("Shop"));
	await page.user.click(page.screen.getByRole("button", { name: "New" }));
	await choose();
	assert.equal(option()?.querySelector("[data-project-look]")?.getAttribute("data-project-look"), "storefront");
	await page.user.click(option()!);
	await choose();
	assert.ok(option()?.querySelector("[data-project-look]") === null);
	await page.loaded();
});

it("shows the look under each machine and in the usual tree", async () => {
	const page = await open();
	await prefer(page.person, "edgardo.machines.by-machine", true);
	await prefer(page.person, "edgardo.machines.all-places", true);
	const { shop } = await world(page);
	// Chosen while they were one row, on this Pi's alone: the other machine's group has it too.
	await prefer(page.person, LOOKS, [{ project: shop, icon: "icon:storefront", color: "blue" }]);
	page.render(<Page />);
	await waitFor(() => assert.equal(drawn(shop, '[data-machine="This device"]'), "storefront blue"));
	await waitFor(() => assert.equal(drawn("p-shop", '[data-machine="vps"]'), "storefront blue"));
	assert.equal(drawn("p-docs", '[data-machine="vps"]'), "folder");
	await page.loaded();
	await page.user.click(page.screen.getByRole("button", { name: "All places" }));
	await waitFor(() =>
		assert.equal(
			document
				.querySelector(`[data-coding-places] [data-coding-fold="${shop}"] [data-project-look]`)
				?.getAttribute("data-project-look"),
			"storefront",
		),
	);
	await page.loaded();
	await page.user.click(await page.screen.findByRole("button", { name: "Menu of webshop" }));
	await page.screen.findAllByRole("menuitem");
	await page.loaded();
	await page.user.click(await page.screen.findByRole("menuitem", { name: "Icon, colour, description…" }));
	await page.screen.findByRole("dialog", { name: "Icon, colour, description of Shop" });
	await page.loaded();
});

it("shows a person their own looks alone, and leaves another's as they are", async () => {
	const page = await open();
	const shop = await project(page, "Shop", await thisDevice(page), await folder("shop"));
	const theirs = [{ project: shop as string, icon: "icon:pets", color: "pink" }];
	const other = await another("Berta");
	await prefer(other, LOOKS, theirs);
	page.render(<Page />);
	await waitFor(() => assert.equal(drawn(shop), "folder"));
	await openWindow(page, /^Shop/);
	await page.user.click(radio(page, "Rocket"));
	await waitFor(async () => assert.equal((await preferred(page.person, LOOKS))?.length, 1));
	assert.equal(drawn(shop), "rocket-launch");
	assert.deepEqual(await preferred(other, LOOKS), theirs);
	await page.loaded();
});

it("draws a folder for an icon of a later version, and keeps it when the colour changes", async () => {
	const page = await open();
	const shop = await project(page, "Shop", await thisDevice(page), await folder("shop"));
	await prefer(page.person, LOOKS, [{ project: shop, icon: "icon:teleporter", color: "gold" }]);
	page.render(<Page />);
	await waitFor(() => assert.equal(drawn(shop), "folder"));
	await openWindow(page, /^Shop/);
	assert.ok(isChosen(page, "No colour") && !isChosen(page, "Folder"));
	await page.user.click(radio(page, "Teal"));
	await waitFor(() => assert.equal(drawn(shop), "folder teal"));
	await waitFor(async () =>
		assert.deepEqual(await preferred(page.person, LOOKS), [
			{ project: shop, icon: "icon:teleporter", color: "teal" },
		]),
	);
	await page.loaded();
});

it("goes back to the look before, and says why, when it can't be kept", async () => {
	const page = await open();
	const shop = await project(page, "Shop", await thisDevice(page), await folder("shop"));
	page.render(<Page />);
	await waitFor(() => assert.equal(drawn(shop), "folder"));
	await openWindow(page, /^Shop/);
	page.calls.refuse(MyPreferences, "set", new Error("The disk is full."));
	await page.user.click(radio(page, "Rocket"));
	await waitFor(() =>
		assert.match(document.querySelector("[role=dialog]")?.textContent ?? "", /disk is full|went wrong/i),
	);
	assert.equal(drawn(shop), "folder");
	assert.ok(isChosen(page, "Folder"));
	await page.loaded();
});
