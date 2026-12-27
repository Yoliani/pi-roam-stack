// Projects and Chats in the real coding app's sidebar, on a real server with another machine of the test's own.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageView, useHostedRoute, usePageView } from "@earendil-works/pi-roam/v1/web";
import { closeModalRoute, useModalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { look } from "./look.ts";
import { folder, prefer, repository } from "./world.node.ts";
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
	await waitFor(() =>
		assert.deepEqual([cart, near, away, "r-shop", "r-chat"].map(labelOf), [
			undefined,
			undefined,
			"vps",
			"vps",
			"vps",
		]),
	);
	assert.match(document.querySelector('[data-remote-session="r-shop"]')?.textContent ?? "", /Failed/);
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
