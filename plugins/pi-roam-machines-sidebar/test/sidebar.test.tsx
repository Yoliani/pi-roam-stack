// The plugin's group for each machine, a preference, in the real coding app's sidebar, on a real server with a second machine of the test's own
// (`other-machine/`): machines fold open to their projects and sessions, and "All places" brings the usual tree back.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageView, useHostedRoute, usePageView } from "@earendil-works/pi-roam/v1/web";
import { closeModalRoute, useModalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor, within } from "@testing-library/dom";
import { look } from "./look.ts";
import { folder, prefer } from "./world.node.ts";
import { CODING, otherMachine, project, SIDEBAR, session, thisDevice } from "./world.ts";

const REMOTE = "remote-1";
const ELSEWHERE = "remote-p";

function Page() {
	return (
		<>
			<PageView current page={usePageView()} />
			<Panel />
		</>
	);
}

/** Draws the panel the address names, as the chrome's frame does (it is not on this page). */
function Panel() {
	const shown = useModalRouteView();
	const place = useHostedRoute(
		shown.kind === "modal-route" ? shown.modalRoute.route : undefined,
		shown.kind === "modal-route" ? shown.piece : [],
		shown.kind === "modal-route" ? shown.onPiece : () => undefined,
	);
	if (shown.kind !== "modal-route" || place === undefined) return null;
	const { component: View } = shown.modalRoute;
	return <View close={() => closeModalRoute()} route={place as never} />;
}

const under = (name: string) => document.querySelector<HTMLElement>(`[data-machine="${name}"]`);
const sessionsUnder = (name: string) =>
	[...(under(name)?.querySelectorAll("[data-machine-session]") ?? [])].map((row) =>
		row.getAttribute("data-machine-session"),
	);
const panel = () => document.querySelector<HTMLElement>("[data-remote-panel]");
const makes = (page: ComponentPage) => page.calls.log.filter(({ method }) => method === "makeWorkspace");
const press = (page: ComponentPage, selector: string) => {
	const element = document.querySelector(selector);
	assert.ok(element !== null, selector);
	return page.user.click(element);
};

/** The sidebar with the project Shop and its session on This device, a loose session and another Pi on harbour. */
async function opened() {
	const page = await componentPage({ as: "owner", address: CODING, builtIns: SIDEBAR, facets: [look] });
	await prefer(page.person, "edgardo.machines.by-machine", true);
	await prefer(page.person, "edgardo.machines.all-places", true);
	const mac = await thisDevice(page);
	const { machine: vps } = await otherMachine(page, "harbour", {
		sessions: [
			{ id: REMOTE, name: "Remote one", parent: ELSEWHERE, status: "failed", touchedAt: String(Date.now()) },
		],
		projects: [{ id: ELSEWHERE, name: "Elsewhere" }],
		server: "other-pi",
		root: "other-root",
	});
	const shop = await project(page, "Shop", mac, await folder("shop"));
	const s1 = await session(page, shop, "Fix cart", mac);
	const s2 = await session(page, page.pi, "Loose one", vps);
	page.render(<Page />);
	await waitFor(() => {
		assert.deepEqual(sessionsUnder("This device"), [s1]);
		assert.deepEqual(sessionsUnder("harbour"), [s2]);
		// The Pi on another machine lists its sessions under that machine, with the project each is in.
		assert.match(under("harbour")?.textContent ?? "", /Elsewhere1 chatRemote one/);
	});
	await page.loaded();
	return { page, mac, vps, shop, s1, s2 };
}

it("shows each session under its machine, folds, and keeps the usual tree", async () => {
	const { page, shop, s1 } = await opened();
	const before = page.calls.log.length;
	// The project shows under the machine its session runs on, and only there.
	assert.ok(under("This device")?.querySelector(`[data-machine-place="${shop}"]`) !== null);
	assert.ok(under("harbour")?.querySelector("[data-machine-place]") === null);
	// The group says the machine: no session under it does. The usual tree's rows stand under none.
	assert.equal(document.querySelectorAll("[data-machine] [data-on-machine]").length, 0);
	// The project folds, then the machine.
	const mine = within(under("This device") as HTMLElement);
	await page.user.click(mine.getByRole("button", { name: "Hide what is in Shop" }));
	await waitFor(() => assert.deepEqual(sessionsUnder("This device"), []));
	await page.user.click(mine.getByRole("button", { name: "Show what is in Shop" }));
	await waitFor(() => assert.deepEqual(sessionsUnder("This device"), [s1]));
	await press(page, '[data-machine="harbour"] button[aria-expanded]');
	await waitFor(() => assert.deepEqual(sessionsUnder("harbour"), []));
	// The usual tree and its Archive stay on the page; "All places" is what hides or shows them.
	const usual = () =>
		["places", "archive"].map((part) =>
			document.querySelector(`[data-coding-${part}]`)?.checkVisibility({ visibilityProperty: true }),
		);
	assert.deepEqual(usual(), [false, false]);
	assert.ok(document.querySelector('[data-machines-places="folded"]') !== null);
	await page.user.click(page.screen.getByRole("button", { name: "All places" }));
	await waitFor(() => assert.ok(document.querySelector('[data-machines-places="open"]') !== null));
	assert.deepEqual(usual(), [true, true]);
	await page.loaded();
	assert.deepEqual(page.calls.log.slice(before), [], "the sidebar changes nothing");
});

it("shows another Pi's project as a folder, and opens it and its sessions in this page", async () => {
	const { page } = await opened();
	const other = within(under("harbour") as HTMLElement);
	// A remote project folds; folded, a dot says what goes on inside.
	await page.user.click(other.getByRole("button", { name: "Hide what is in Elsewhere" }));
	await waitFor(() => assert.ok(document.querySelector("[data-remote-session]") === null));
	assert.ok(document.querySelector('[data-remote-project] [data-inside="failed"]') !== null);
	await page.user.click(other.getByRole("button", { name: "Show what is in Elsewhere" }));
	await waitFor(() => assert.ok(document.querySelector("[data-remote-session]") !== null));
	// It and its sessions open in this page's own address, never by a new tab or another origin (the Mac app opens
	// another window for those).
	const links = [...(under("harbour")?.querySelectorAll<HTMLAnchorElement>("a[href*='modal=']") ?? [])];
	// The project and its failed session; that one's second line has its link once more, for the pointer alone.
	assert.equal(links.filter((link) => !link.hasAttribute("data-hit")).length, 2);
	assert.equal(links.length, 4);
	for (const link of links) {
		assert.equal(link.origin, location.origin);
		assert.equal(link.target, "");
	}
	await page.user.click(other.getByRole("link", { name: /^Remote one/ }));
	await waitFor(() => assert.equal(panel()?.getAttribute("data-remote-panel"), "session"));
	assert.equal(panel()?.getAttribute("aria-label"), "harbour");
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.ok(panel() === null));
	await page.user.click(other.getByRole("link", { name: "Elsewhere" }));
	await waitFor(() => assert.equal(panel()?.getAttribute("data-remote-panel"), "project"));
	assert.equal(panel()?.parentElement?.tagName, "MAIN");
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.ok(panel() === null));
	await page.loaded();
	assert.deepEqual(makes(page), []);
});

it("makes a new session in the project its + is on, and opens it", async () => {
	const { page, mac, shop } = await opened();
	await page.user.hover(under("This device")?.querySelector(`[data-machine-place="${shop}"] a`) as Element);
	await press(page, `[data-place-new="${shop}"]`);
	// The app's own location window, titled for the project.
	await page.screen.findByText("New session in Shop");
	await page.loaded();
	const options = [...document.querySelectorAll("[role='option']")];
	const pick = options.find((e) => e.textContent?.includes("Scratch folder"));
	assert.ok(pick !== undefined);
	await page.user.click(pick);
	await waitFor(() => assert.equal(makes(page).length, 1));
	const [made] = makes(page);
	// In the project, not beside it.
	assert.deepEqual(made?.params, { workspace: shop });
	assert.deepEqual((made?.args[0] as { readonly input?: unknown }).input, {
		model: null,
		location: { kind: "scratch", machine: mac },
		nameFromFirstMessage: true,
	});
	await waitFor(() => assert.equal(sessionsUnder("This device").length, 2));
	const [newest] = (await page.things.children(shop)).filter(({ name }) => name === "Session");
	assert.ok(newest !== undefined);
	await waitFor(() => assert.equal(location.pathname, `/w/${page.pi}/${shop}/${newest.workspace}`));
	await page.loaded();
});

it("offers a new session and a new project on each machine, each made in that machine's own Pi", async () => {
	const { page, vps } = await opened();
	const choose = async (machine: string, what: string) => {
		await press(page, `[data-machine-new="${machine}"]`);
		await page.user.click(await page.screen.findByRole("menuitem", { name: what }));
		// Closed for good: until then a key is the menu's.
		await waitFor(() => assert.ok(document.querySelector("[role=menu]") === null));
	};
	await choose("harbour", "New session");
	await waitFor(() => assert.equal(panel()?.getAttribute("data-remote-panel"), "project"));
	assert.ok(decodeURIComponent(location.search).includes(`/${vps}/root`), location.search);
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.ok(panel() === null));
	// This device's are the app's own: the add sheet on a new project, and the location window.
	await choose("This device", "New project…");
	const sheet = () => document.querySelector("[role=dialog]");
	await waitFor(() => assert.ok(sheet() !== null));
	await page.loaded();
	assert.match(sheet()?.textContent ?? "", /New in GlobalProject/);
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.ok(sheet() === null));
	await choose("This device", "New session");
	await page.screen.findByText("New session on This device");
	await page.loaded();
	assert.deepEqual(makes(page), []);
});
