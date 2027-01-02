// The person's own order of the captains in the coding app's own sidebar, in a page of a real browser on a real server:
// moved by a real drag of the mouse and from the row's menu, and kept for the person.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { homePath } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { Captain } from "../contract.ts";
import { CaptainOrder } from "../preferences.ts";
import { makeCaptain } from "./captain-world.node.ts";
import {
	App,
	BUILT_INS,
	drag,
	drags,
	itemOf,
	kept,
	linkOf,
	listed,
	menuClosed,
	menuOf,
	mine,
	names,
	opened,
	PHONE,
	pick,
} from "./in-sidebar.tsx";

it("drags a captain by its quiet line as by its name: it moves, and carries the same to a chat", async () => {
	const { page } = await opened();
	const carried = drags();
	const quiet = () => itemOf("Compass").querySelector<HTMLElement>("[data-second-line] > a")!;
	await drag(page, "Compass", "Compass", 0.5);
	await page.user.mouse.up();
	await drag(page, "Compass", "Anchor", 0.2, quiet());
	await waitFor(() => assert.equal(itemOf("Anchor").dataset.captainLanding, "before"));
	await page.user.mouse.up();
	await listed("Compass", "Anchor", "Beacon");
	assert.equal(carried.length, 2);
	assert.ok(
		carried[0]!.some((type) => type.includes("mention")),
		String(carried[0]),
	);
	assert.deepEqual(carried[1], carried[0]);
	await page.loaded();
});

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
	assert.deepEqual(await menuOf(page, "Anchor"), ["Move down", "New group…"]);
	await pick(page, "Move down");
	await listed("Beacon", "Anchor", "Compass");
	assert.deepEqual(await menuOf(page, "Anchor"), ["Move up", "Move down", "New group…", "Sort captains by name"]);
	await pick(page, "Move down");
	await listed("Beacon", "Compass", "Anchor");
	assert.deepEqual(await menuOf(page, "Anchor"), ["Move up", "New group…", "Sort captains by name"]);
	await pick(page, "Move up");
	await listed("Beacon", "Anchor", "Compass");
	// The menu before gives the focus back a moment after it is gone, and would take it from the next one.
	await waitFor(() => assert.ok(itemOf("Anchor").contains(document.activeElement)));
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
	assert.deepEqual(await menuOf(page, "Beacon"), ["Move up", "Move down", "New group…"]);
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
