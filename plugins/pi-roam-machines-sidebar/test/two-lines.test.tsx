// A project's row of two lines in the real coding app's sidebar: its picture as high as both, what stands under the
// name, and the description written in the project's window.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageView, useHostedRoute, usePageView } from "@earendil-works/pi-roam/v1/web";
import { closeModalRoute, useModalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { look } from "./look.ts";
import { folder, prefer, preferred } from "./world.node.ts";
import { CODING, otherMachine, project, SIDEBAR, session, thisDevice } from "./world.ts";

const DESCRIPTIONS = "edgardo.machines.descriptions";
const LOOKS = "edgardo.machines.looks";
const SIZES = [DESKTOP, { ...PHONE, width: 390 }, { ...PHONE, width: 320 }] as const;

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

const rowOf = (id: string) => document.querySelector<HTMLElement>(`[data-machine-place="${id}"] [data-two-lines]`);
const words = (id: string) => rowOf(id)?.querySelector("[data-second-line]")?.textContent;
const box = (id: string, selector: string) => rowOf(id)!.querySelector(selector)!.getBoundingClientRect();

it("stands each project in two lines beside a picture as high as both, and keeps a description", async () => {
	const page = await componentPage({ as: "owner", address: CODING, builtIns: SIDEBAR, facets: [look] });
	const device = await thisDevice(page);
	const shop = await project(page, "Shop", device, await folder("shop-pages"));
	const plain = await project(page, "Plain", device, await folder("plain"));
	await prefer(page.person, LOOKS, [{ project: shop, icon: "emoji:🌱", color: "green" }]);
	page.render(<Page />);
	await waitFor(() => assert.equal(words(shop), "No chats · shop-pages"));
	assert.equal(words(plain), "No chats · plain");
	// Without a choice a folder on a tile, never a letter.
	const tile = rowOf(plain)!.querySelector<HTMLElement>("[data-project-look]")!;
	assert.equal(tile.getAttribute("data-project-look"), "folder");
	assert.equal(tile.textContent, "");
	for (const id of [shop, plain]) {
		const name = box(id, "[data-coding-row-name]");
		const said = box(id, "[data-second-line] > span");
		const picture = box(id, "[data-project-look]");
		assert.equal(rowOf(id)!.getBoundingClientRect().height, 46);
		assert.ok(picture.top <= name.top + 1 && picture.bottom >= said.bottom - 1, "the picture is as high as both");
		assert.equal(said.left, name.left);
		assert.ok(said.top >= name.bottom - 2);
	}

	const link = await page.screen.findByRole("link", { name: /^Shop/ });
	await page.loaded();
	link.focus();
	await page.user.keyboard("{Shift>}{F10}{/Shift}");
	await page.screen.findAllByRole("menuitem");
	await page.loaded();
	await page.user.click(await page.screen.findByRole("menuitem", { name: "Icon, colour, description…" }));
	const field = await waitFor(() => {
		const found = document.querySelector<HTMLInputElement>("[data-look-description]");
		assert.ok(found !== null);
		return found;
	});
	await page.loaded();
	// The closing menu gives the focus back to the row a moment later: typing before then would lose letters to it.
	for (let tries = 0; document.activeElement !== link && tries < 50; tries++)
		await new Promise((done) => setTimeout(done, 20));
	await page.user.type(field, "Sells seeds by post ");
	await waitFor(() => assert.equal(words(shop), "Sells seeds by post"));
	assert.equal(field.value, "Sells seeds by post ");
	await waitFor(async () =>
		assert.deepEqual(await preferred(page.person, DESCRIPTIONS), [
			{ project: shop, description: "Sells seeds by post" },
		]),
	);
	// Its icon and colour are kept as they were, under their own key, and Reset takes those alone.
	assert.deepEqual(await preferred(page.person, LOOKS), [{ project: shop, icon: "emoji:🌱", color: "green" }]);
	await page.user.click(page.screen.getByRole("button", { name: "Reset" }));
	await waitFor(async () => assert.deepEqual(await preferred(page.person, LOOKS), []));
	assert.equal(words(shop), "Sells seeds by post");
	await page.user.clear(field);
	await waitFor(() => assert.equal(words(shop), "No chats · shop-pages"));
	await waitFor(async () => assert.deepEqual(await preferred(page.person, DESCRIPTIONS), []));
	await page.loaded();
});

/** What each drag that starts from now on carries, by its formats. */
function drags(): string[][] {
	const seen: string[][] = [];
	// The window hears last: after every handler has put its own in.
	window.addEventListener("dragstart", (event) => seen.push([...(event.dataTransfer?.types ?? [])].sort()));
	return seen;
}

it("drags a project by its quiet line with all that a drag by its name carries", async () => {
	const page = await componentPage({ as: "owner", address: CODING, builtIns: SIDEBAR, facets: [look] });
	const shop = await project(page, "Shop", await thisDevice(page), await folder("shop-drag"));
	page.render(<Page />);
	await waitFor(() => assert.equal(words(shop), "No chats · shop-drag"));
	await page.loaded();
	const carried = drags();
	const { mouse } = page.user;
	for (const selector of ["a[data-coding-row]", "[data-second-line] > a"]) {
		const from = rowOf(shop)!.querySelector<HTMLElement>(selector)!;
		const at = from.getBoundingClientRect();
		await mouse.move(from);
		await mouse.down();
		for (const dx of [20, 40, 60]) await mouse.move({ x: at.left + dx, y: at.top + at.height / 2 });
		await mouse.up();
	}
	assert.equal(carried.length, 2);
	assert.ok(
		carried[0]!.some((type) => type.includes("mention")),
		String(carried[0]),
	);
	assert.deepEqual(carried[1], carried[0]);
	await page.loaded();
});

/** Where a row of two lines has its picture, its name and its words, each from the row's own edges. */
function placed(row: Element) {
	const box = row.getBoundingClientRect();
	const picture = row.querySelector("[data-project-look]")!.getBoundingClientRect();
	const name = (
		row.querySelector("[data-coding-row-name]") ?? row.querySelector("a > span:first-child")!
	).getBoundingClientRect();
	const words = row.querySelector("[data-second-line] > span")!.getBoundingClientRect();
	const round = (value: number) => Math.round(value);
	return {
		height: round(box.height),
		picture: [round(picture.left - box.left), round(picture.width), round(picture.height)],
		middle: round(picture.top + picture.height / 2 - (box.top + box.height / 2)),
		gap: round(name.left - picture.right),
		words: round(words.left - name.left),
	};
}

/** On a phone the list is its drawer, kept mounted while closed, shown as it stands open. */
function showDrawer() {
	const drawer = document.querySelector<HTMLElement>("[data-coding-drawer-kept]");
	if (drawer === null) return undefined;
	for (let each: Element | null = drawer; each !== null; each = each.parentElement) each.removeAttribute("hidden");
	drawer.style.cssText = "transform: none; translate: none; opacity: 1; visibility: visible";
	return drawer;
}

for (const grouped of [false, true]) {
	const where = grouped ? "under its machine" : "in the lists";
	it(`places another Pi's picture ${where} as this Pi's, at every width`, async () => {
		const page = await componentPage({ as: "owner", address: CODING, builtIns: SIDEBAR, facets: [look] });
		const mac = await thisDevice(page);
		const shop = await project(page, "Shop", mac, await folder(`shop-place-${grouped}`));
		await session(page, page.pi, "Chat", mac);
		await otherMachine(page, "vps", {
			sessions: [{ id: "far", name: "Far away", parent: "p-docs" }],
			projects: [{ id: "p-docs", name: "Docs", folder: "/srv/docs" }],
			server: "other-pi",
			root: "other-root",
		});
		await prefer(page.person, "edgardo.machines.by-machine", grouped);
		page.render(<Page />);
		for (const size of SIZES) {
			await page.setViewport(size);
			const found = await waitFor(() => {
				const within = size.width < 768 ? showDrawer()! : document;
				const own = within.querySelector(`[data-machine-place="${shop}"] [data-two-lines]`);
				const other = within.querySelector('[data-remote-project="p-docs"] [data-two-lines]');
				assert.ok(own?.querySelector("[data-project-look]") && other?.querySelector("[data-project-look]"));
				return { own: own!, other: other! };
			});
			await page.loaded();
			assert.deepEqual(placed(found.other), placed(found.own), `${size.width} px`);
		}
		await page.loaded();
	});
}
