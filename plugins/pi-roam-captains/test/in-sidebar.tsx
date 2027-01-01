// The captains in the coding app's own sidebar, for page tests: the page, what it lists, a real drag of the mouse, and a
// row's menu.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { componentOf, homePath, PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { waitFor } from "@testing-library/dom";
import { CaptainOrder } from "../preferences.ts";
import { makeCaptain } from "./captain-world.node.ts";

export const PHONE = { width: 402, height: 874, phone: true };
export const BUILT_INS =
	"things environments sessions transcript mentions layout coding commands providers preferences".split(" ");

/** The title bar is the chrome's, which isn't here: its items stand in the page, the sidebar's button on a phone too. */
const BAR = [componentOf(TitleBarItem, ({ children }) => <>{children}</>)];

export const App = () => <PageView current page={usePageView()} />;

const items = () => [...document.querySelectorAll<HTMLElement>("[data-captains] [data-captain]")];
export const names = () => items().map((item) => item.querySelector("[data-coding-row-name]")?.textContent ?? "");
export const listed = (...wanted: string[]) => waitFor(() => assert.deepEqual(names(), wanted));
export const itemOf = (name: string) => items()[names().indexOf(name)]!;
export const linkOf = (name: string) => itemOf(name).querySelector<HTMLElement>("[data-coding-row]")!;

/** The coding app with captains Anchor, Beacon and Compass, none of them open. */
export async function opened(more: Partial<Parameters<typeof componentPage>[0]> = {}) {
	const page = await componentPage({
		as: "owner",
		address: homePath([], CodingApp),
		builtIns: BUILT_INS,
		components: BAR,
		...more,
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

export const mine = (page: ComponentPage) => page.host.get(MyPreferences, { key: CaptainOrder.name }, context);
export const kept = async (page: ComponentPage, made: Record<string, WorkspaceId>) => {
	const { value } = await until((await mine(page)).current, () => true, context);
	return (value as WorkspaceId[]).map((id) => Object.keys(made).find((name) => made[name] === id));
};

/** Holds captain `name` with the mouse over a point `share` down captain `over`. */
export async function drag(page: ComponentPage, name: string, over: string, share: number, by = linkOf(name)) {
	const { mouse } = page.user;
	await mouse.move(by);
	await mouse.down();
	const from = by.getBoundingClientRect();
	await mouse.move({ x: from.left + 20, y: from.top + 25 });
	const box = itemOf(over).getBoundingClientRect();
	const to = { x: box.left + 60, y: box.top + box.height * share };
	// The browser says "enter" at the first move over an element, and "over" only from the second one on.
	for (let move = 0; move < 4; move++) await mouse.move(to);
}

/** What each drag that starts from now on carries, by its formats. */
export function drags(): string[][] {
	const seen: string[][] = [];
	// The window hears last: after every handler has put its own in.
	window.addEventListener("dragstart", (event) => seen.push([...(event.dataTransfer?.types ?? [])].sort()));
	return seen;
}

/** The titles of the row's menu for its place in the list, once it is open. */
export async function menuOf(page: ComponentPage, name: string) {
	await page.user.hover(linkOf(name));
	await page.user.click(itemOf(name).querySelector("[data-coding-more]")!);
	const all = () => [...document.querySelectorAll<HTMLElement>("[data-coding-action]")];
	await waitFor(() => assert.ok(all().some((each) => each.dataset.codingAction === "edgardo.captains.settings")));
	return all()
		.map((each) => each.textContent ?? "")
		.filter((title) => /^(Move (up|down|to group…)|New group…|Remove from group|Sort captains by name)$/.test(title));
}
export const menuClosed = () => waitFor(() => assert.ok(document.querySelector("[data-coding-action]") === null));
export async function pick(page: ComponentPage, title: string) {
	await page.user.click(page.screen.getByText(title));
	await menuClosed();
}
