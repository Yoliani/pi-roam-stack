// The person's groups of captains in the coding app's own sidebar, in a page of a real browser on a real server: made,
// named and removed from the menus, by mouse, keyboard and finger, folded, dragged between, and kept for the person.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useHostedRoute } from "@earendil-works/pi-roam/v1/web";
import { useModalRouteView } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import type { CaptainGroup } from "../groups.ts";
import { CaptainGroups } from "../preferences.ts";
import { askAll, makeCaptain } from "./captain-world.node.ts";
import { App, BUILT_INS, drag, itemOf, kept, linkOf, menuClosed, menuOf, opened, PHONE, pick } from "./in-sidebar.tsx";

type Made = Record<string, WorkspaceId>;

const labels = () => [...document.querySelectorAll<HTMLElement>("[data-captains] [data-captain-label]")];
const nameOf = (label: HTMLElement) => label.querySelector("[data-captain-group-fold] > span")?.textContent ?? "";
const labelOf = (name: string) => labels().find((label) => nameOf(label) === name)!;
const foldOf = (name: string) => labelOf(name).querySelector<HTMLElement>("[data-captain-group-fold]")!;
const markOf = (name: string) =>
	labelOf(name).querySelector<HTMLElement>("[data-captain-group-mark]")?.dataset.captainGroupMark;
/** What the section shows, from the top: "# Work" for a label, else a captain's name. */
const lines = () =>
	[...document.querySelectorAll<HTMLElement>("[data-captains] :is([data-captain-label], [data-captain])")]
		.filter((line) => line.checkVisibility())
		.map((line) =>
			line.dataset.captain === undefined
				? `# ${nameOf(line)}`
				: (line.querySelector("[data-coding-row-name]")?.textContent ?? ""),
		);
const shows = (...wanted: string[]) => waitFor(() => assert.deepEqual(lines(), wanted));

const mine = (page: ComponentPage) => page.host.get(MyPreferences, { key: CaptainGroups.name }, context);
/** The groups as they are kept: "Work: Anchor Beacon". */
const keptGroups = async (page: ComponentPage, made: Made) => {
	const { value } = await until((await mine(page)).current, () => true, context);
	const called = (id: string) => Object.keys(made).find((name) => made[name] === id);
	return (value as CaptainGroup[]).map(({ name, captains }) => `${name}: ${captains.map(called).join(" ")}`);
};
/** Another device of the person keeps these groups. */
const elsewhere = async (page: ComponentPage, made: Made, groups: Record<string, string>) =>
	(await mine(page)).set(
		{
			version: CaptainGroups.version,
			value: Object.entries(groups).map(([name, captains]) => ({
				id: name.toLowerCase(),
				name,
				captains: captains.split(" ").map((each) => made[each]!),
			})),
		},
		context,
	);

const field = () => document.querySelector<HTMLInputElement>("[data-captain-group-name]");
const save = () => document.querySelector<HTMLButtonElement>("[data-captain-group-save]")!;
const windowOpen = () => waitFor(() => assert.ok(field() !== null && document.activeElement === field()));
const windowClosed = () => waitFor(() => assert.ok(document.querySelector("[data-captain-group-sheet]") === null));

/** The row's menu is off the page, not only closed, and a frame has passed since. */
const menuFaded = async () => {
	await waitFor(() => assert.ok(document.querySelector("[data-coding-menu], [data-coding-context-menu]") === null));
	await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
};

/** Puts captain `name` in a new group `group` from its row's menu. */
async function newGroup(page: ComponentPage, name: string, group: string) {
	await menuOf(page, name);
	await pick(page, "New group…");
	await windowOpen();
	await page.user.type(field()!, group);
	await page.user.click(save());
	await windowClosed();
}

/** Picks `title` in the menu of group `name`. */
async function groupMenu(page: ComponentPage, name: string, title?: string) {
	await page.user.hover(labelOf(name));
	await page.user.click(labelOf(name).querySelector("[data-captain-group-more]")!);
	await page.screen.findByRole("menuitem", { name: "Remove group" });
	const titles = page.screen.getAllByRole("menuitem").map((item) => item.textContent);
	if (title === undefined) await page.user.keyboard("{Escape}");
	else await page.user.click(page.screen.getByRole("menuitem", { name: title }));
	await waitFor(() => assert.equal(page.screen.queryAllByRole("menuitem").length, 0));
	return titles;
}

it("groups captains from their menus: labels only while one is in a group, Ungrouped only while one isn't", async () => {
	const { page, made } = await opened();
	await shows("Anchor", "Beacon", "Compass");
	assert.equal(labels().length, 0, "nothing to see before the first group");
	await newGroup(page, "Beacon", "  Side   projects ");
	await shows("# Side projects", "Beacon", "# Ungrouped", "Anchor", "Compass");
	assert.ok(foldOf("Ungrouped").getAttribute("aria-expanded") === "true");
	assert.ok(labelOf("Ungrouped").querySelector("[data-captain-group-more]") === null, "it can't be named or removed");

	assert.deepEqual(await menuOf(page, "Anchor"), ["Move down", "Move to group…", "New group…"]);
	await pick(page, "Move to group…");
	await page.screen.findByRole("dialog", { name: "Move to group" });
	await page.loaded();
	await page.user.click(document.querySelector<HTMLElement>("[data-captain-group-choice]")!);
	await windowClosed();
	await shows("# Side projects", "Anchor", "Beacon", "# Ungrouped", "Compass");
	await newGroup(page, "Compass", "Work");
	await shows("# Side projects", "Anchor", "Beacon", "# Work", "Compass");
	assert.deepEqual(await keptGroups(page, made), ["Side projects: Beacon Anchor", "Work: Compass"]);
	assert.deepEqual(await kept(page, made), [], "the order is a matter of its own");

	// Up and down stay inside the group.
	assert.deepEqual(await menuOf(page, "Compass"), ["Move to group…", "New group…", "Remove from group"]);
	await page.user.keyboard("{Escape}");
	await menuClosed();
	await menuOf(page, "Anchor");
	await pick(page, "Move down");
	await shows("# Side projects", "Beacon", "Anchor", "# Work", "Compass");
	assert.deepEqual(await menuOf(page, "Anchor"), [
		"Move up",
		"Move to group…",
		"New group…",
		"Remove from group",
		"Sort captains by name",
	]);
	await pick(page, "Sort captains by name");
	await shows("# Side projects", "Anchor", "Beacon", "# Work", "Compass");

	// With its last captain a group goes, and with the last group every label.
	await menuOf(page, "Compass");
	await pick(page, "Remove from group");
	await shows("# Side projects", "Anchor", "Beacon", "# Ungrouped", "Compass");
	await menuOf(page, "Anchor");
	await pick(page, "Remove from group");
	await shows("# Side projects", "Beacon", "# Ungrouped", "Anchor", "Compass");
	await menuOf(page, "Beacon");
	await pick(page, "Remove from group");
	await shows("Anchor", "Beacon", "Compass");
	await waitFor(async () => assert.deepEqual(await keptGroups(page, made), []));
});

it("folds a group and remembers it, says what goes on inside, and keeps the captain on screen in sight", async () => {
	const { page, made } = await opened();
	const by = { kind: "person", person: page.person } as const;
	const crewOf = (captain: string, name: string) =>
		page.things.makeWorkspace({ kind: SessionWorkspace.name, workspace: made[captain]!, name, input: {}, by });
	const [migrate, tidy] = [await crewOf("Anchor", "Migrate"), await crewOf("Beacon", "Tidy up")];
	await elsewhere(page, made, { Work: "Anchor Beacon" });
	await shows("# Work", "Anchor", "Beacon", "# Ungrouped", "Compass");
	await page.user.click(foldOf("Work"));
	await shows("# Work", "# Ungrouped", "Compass");
	assert.match(foldOf("Work").textContent ?? "", /2$/, "how many it has");
	assert.equal(markOf("Work"), undefined);
	await page.things.setFacts({
		row: tidy,
		kind: SessionWorkspace.name,
		touchedAt: ids.epochMs(1),
		attention: "working",
		summary: { run: "busy", busy: 1, answeredAt: 1, main: "1" },
	});
	await waitFor(() => assert.equal(markOf("Work"), "working"));
	await askAll(sessionOf(migrate), ["Now?"]);
	await waitFor(() => assert.equal(markOf("Work"), "asks", "who waits for the person comes first"));
	assert.ok(page.screen.queryByRole("button", { name: /Work.*waits for your answer/ }) !== null);
	await page.user.click(foldOf("Ungrouped"));
	await shows("# Work", "# Ungrouped");
	await page.loaded();

	page.render(null);
	page.render(<App />);
	await shows("# Work", "# Ungrouped");
	await page.user.click(foldOf("Work"));
	await shows("# Work", "Anchor", "Beacon", "# Ungrouped");
	assert.equal(markOf("Work"), undefined, "open, its captains say it themselves");
	await page.loaded();
	await page.user.click(linkOf("Beacon"));
	await waitFor(() => assert.ok(location.pathname.includes(made.Beacon!)));
	await page.loaded();
	await page.user.click(foldOf("Work"));
	await shows("# Work", "Beacon", "# Ungrouped");
	// Also when a session of its crew is on screen and its crew is folded.
	const crew = () => itemOf("Beacon").querySelector<HTMLElement>("[data-captain-fold]")!;
	if (crew().getAttribute("aria-expanded") === "false") await page.user.click(crew());
	const session = () => itemOf("Beacon").querySelector<HTMLElement>(`[data-coding-row="${tidy}"]`);
	await waitFor(() => assert.ok(session() !== null));
	await page.loaded();
	await page.user.click(session()!);
	await waitFor(() => assert.ok(location.pathname.includes(tidy)));
	await page.loaded();
	await page.user.click(crew());
	await waitFor(() => assert.ok(session() === null));
	await shows("# Work", "Beacon", "# Ungrouped");
});

it("drags a captain inside its group, into another at its place, and into a folded one", async () => {
	const { page, made } = await opened();
	await elsewhere(page, made, { Work: "Anchor Beacon" });
	await shows("# Work", "Anchor", "Beacon", "# Ungrouped", "Compass");
	await page.loaded();
	const lineAt = (name: string, side: string) =>
		waitFor(() => assert.equal(itemOf(name).dataset.captainLanding, side));
	await drag(page, "Beacon", "Anchor", 0.2);
	await lineAt("Anchor", "before");
	await page.user.mouse.up();
	await shows("# Work", "Beacon", "Anchor", "# Ungrouped", "Compass");
	assert.deepEqual(await keptGroups(page, made), ["Work: Anchor Beacon"]);

	await drag(page, "Compass", "Anchor", 0.2);
	await lineAt("Anchor", "before");
	assert.equal(document.querySelectorAll("[data-captain-landing]").length, 1);
	await page.user.mouse.up();
	await shows("# Work", "Beacon", "Compass", "Anchor");
	await waitFor(async () => assert.deepEqual(await keptGroups(page, made), ["Work: Anchor Beacon Compass"]));

	await menuOf(page, "Compass");
	await pick(page, "Remove from group");
	await shows("# Work", "Beacon", "Anchor", "# Ungrouped", "Compass");
	// The end of a group is its last captain's lower half, not the next group.
	await drag(page, "Beacon", "Anchor", 0.9);
	await lineAt("Anchor", "after");
	await page.user.mouse.up();
	await shows("# Work", "Anchor", "Beacon", "# Ungrouped", "Compass");
	await drag(page, "Anchor", "Compass", 0.9);
	await lineAt("Compass", "after");
	await page.user.mouse.up();
	await shows("# Work", "Beacon", "# Ungrouped", "Compass", "Anchor");

	await page.user.click(foldOf("Work"));
	await shows("# Work", "# Ungrouped", "Compass", "Anchor");
	const order = await kept(page, made);
	const { mouse } = page.user;
	await mouse.move(linkOf("Anchor"));
	await mouse.down();
	const from = linkOf("Anchor").getBoundingClientRect();
	await mouse.move({ x: from.left + 20, y: from.top + 25 });
	const box = labelOf("Work").getBoundingClientRect();
	for (let move = 0; move < 4; move++) await mouse.move({ x: box.left + 60, y: box.top + box.height / 2 });
	await waitFor(() => assert.equal(labelOf("Work").dataset.captainLanding, "label"));
	await mouse.up();
	await shows("# Work", "# Ungrouped", "Compass");
	await waitFor(async () => assert.deepEqual(await keptGroups(page, made), ["Work: Beacon Anchor"]));
	assert.deepEqual(await kept(page, made), order, "a folded group shows no place to choose");
});

it("names, moves and removes a group from its label's menu", async () => {
	const { page, made } = await opened();
	await elsewhere(page, made, { Work: "Anchor", Home: "Beacon" });
	await shows("# Work", "Anchor", "# Home", "Beacon", "# Ungrouped", "Compass");
	assert.deepEqual(await groupMenu(page, "Work"), ["Rename…", "Move down", "Remove group"]);
	await groupMenu(page, "Home", "Move up");
	await shows("# Home", "Beacon", "# Work", "Anchor", "# Ungrouped", "Compass");
	await groupMenu(page, "Home", "Move down");
	await shows("# Work", "Anchor", "# Home", "Beacon", "# Ungrouped", "Compass");

	await groupMenu(page, "Home", "Rename…");
	await page.screen.findByRole("dialog", { name: "Rename group" });
	await windowOpen();
	assert.equal(field()!.value, "Home");
	await page.loaded();
	for (const [typed, why] of [
		["work", "You have a group called “Work” already."],
		["ungrouped", "Captains in no group stand under this name. Choose another one."],
		["   ", undefined],
	] as const) {
		await page.user.clear(field()!);
		await page.user.type(field()!, typed);
		assert.ok(save().disabled || save().ariaDisabled === "true", typed);
		if (why !== undefined) await page.screen.findByText(why);
		await page.user.keyboard("{Enter}");
	}
	await page.user.clear(field()!);
	await page.user.type(field()!, "x".repeat(80));
	assert.equal(field()!.value.length, 60);
	await page.user.keyboard("{Enter}");
	await windowClosed();
	const long = "x".repeat(60);
	await shows("# Work", "Anchor", `# ${long}`, "Beacon", "# Ungrouped", "Compass");
	const shown = foldOf(long).querySelector<HTMLElement>("span")!;
	assert.ok(shown.scrollWidth > shown.clientWidth, "a long name is cut");
	assert.equal(shown.title, long);
	const rail = document.querySelector<HTMLElement>("[data-captains]")!;
	assert.ok(rail.scrollWidth <= rail.clientWidth, "and widens nothing");

	await groupMenu(page, long, "Remove group");
	await shows("# Work", "Anchor", "# Ungrouped", "Beacon", "Compass");
	await waitFor(() => assert.ok(document.activeElement === linkOf("Beacon"), "the focus goes on to its captain"));
	await groupMenu(page, "Work", "Remove group");
	await shows("Anchor", "Beacon", "Compass");
	await waitFor(async () => assert.deepEqual(await keptGroups(page, made), []));
});

/** Walks an open menu down to `title` with the keyboard and picks it. */
async function chooseByKey(page: ComponentPage, title: string) {
	await waitFor(() => assert.ok(page.screen.queryByText(title) !== null));
	await page.loaded();
	for (let tries = 0; tries < 20 && document.activeElement?.textContent !== title; tries++)
		await page.user.keyboard("{ArrowDown}");
	await page.user.keyboard("{Enter}");
}

it("does all of it with the keyboard, and gives the focus back", async () => {
	const { page } = await opened();
	const choose = (title: string) => chooseByKey(page, title);
	linkOf("Compass").focus();
	await page.user.keyboard("{Shift>}{F10}{/Shift}");
	await choose("New group…");
	await windowOpen();
	// As a person types: later than the menu takes to fade out and give the focus back to the row.
	await menuFaded();
	assert.ok(document.activeElement === field(), "the menu takes no focus from the window");
	await page.user.keyboard("Work{Enter}");
	await windowClosed();
	await shows("# Work", "Compass", "# Ungrouped", "Anchor", "Beacon");
	await waitFor(() => assert.ok(document.activeElement === linkOf("Compass")));

	foldOf("Work").focus();
	await page.user.keyboard("{Enter}");
	await shows("# Work", "# Ungrouped", "Anchor", "Beacon");
	// A captain moved there opens it: it stays in sight, and the focus with it.
	linkOf("Beacon").focus();
	await page.user.keyboard("{Shift>}{F10}{/Shift}");
	await choose("Move to group…");
	const choice = () => document.querySelector<HTMLElement>("[data-captain-group-choice]");
	await waitFor(() => assert.ok(choice() !== null));
	await page.loaded();
	for (let tries = 0; tries < 10 && document.activeElement !== choice(); tries++) await page.user.keyboard("{Tab}");
	await page.user.keyboard("{Enter}");
	await windowClosed();
	await shows("# Work", "Beacon", "Compass", "# Ungrouped", "Anchor");
	await waitFor(() => assert.ok(document.activeElement === linkOf("Beacon")));

	const more = () => labelOf("Work").querySelector<HTMLElement>("[data-captain-group-more]")!;
	foldOf("Work").focus();
	await page.user.keyboard("{Tab}");
	assert.ok(document.activeElement === more());
	assert.equal(getComputedStyle(more()).opacity, "1", "seen once it has the focus");
	await page.user.keyboard("{Enter}");
	await choose("Rename…");
	await windowOpen();
	await page.user.keyboard("Office{Enter}");
	await windowClosed();
	await shows("# Office", "Beacon", "Compass", "# Ungrouped", "Anchor");
});

/** The window an address names, which the chrome draws in the app. */
function Windows() {
	const shown = useModalRouteView();
	return shown.kind === "modal-route" ? <Window shown={shown} /> : null;
}
function Window({ shown }: { readonly shown: Extract<ReturnType<typeof useModalRouteView>, { kind: "modal-route" }> }) {
	const { component: View, route: shape } = shown.modalRoute;
	return <View close={() => history.back()} route={useHostedRoute(shape, shown.piece, shown.onPiece)} />;
}

it("keeps the focus in a captain's settings opened from its row's menu with the keyboard", async () => {
	const { page } = await opened({ builtIns: [...BUILT_INS, "markdown-documents"] });
	page.render(
		<>
			<App />
			<Windows />
		</>,
	);
	await shows("Anchor", "Beacon", "Compass");
	await page.loaded();
	linkOf("Compass").focus();
	await page.user.keyboard("{Shift>}{F10}{/Shift}");
	await chooseByKey(page, "Captain settings…");
	const isInside = () => document.activeElement?.closest("[data-sheet-frame]") != null;
	await waitFor(() => assert.ok(isInside()));
	await menuFaded();
	assert.ok(isInside(), "the menu takes no focus from the window");
	await page.user.keyboard("{Escape}");
	await waitFor(() => assert.ok(document.querySelector("[data-sheet-frame]") === null));
	await waitFor(() => assert.ok(document.activeElement === linkOf("Compass")));
});

it("does all of it on a phone, with targets a finger hits", async () => {
	const { page } = await opened();
	await page.setViewport(PHONE);
	const drawer = () => document.querySelector("[data-coding-rail-open]");
	await waitFor(() => assert.ok(drawer() !== null));
	await page.user.click(drawer()!);
	await shows("Anchor", "Beacon", "Compass");
	await page.loaded();
	const more = async (name: string, title: string) => {
		await page.user.click(itemOf(name).querySelector("[data-coding-more]")!);
		await waitFor(() => assert.ok(page.screen.queryByText(title) !== null));
		await page.loaded();
		await pick(page, title);
	};
	await more("Beacon", "New group…");
	// Pi's sheets leave the focus alone on a phone, where it would bring the keyboard.
	await waitFor(() => assert.ok(field() !== null));
	await page.loaded();
	await page.user.type(field()!, "Work");
	await page.user.click(save());
	await windowClosed();
	await shows("# Work", "Beacon", "# Ungrouped", "Anchor", "Compass");
	for (const target of labels().flatMap((label) => [...label.querySelectorAll("button")]))
		assert.ok(target.getBoundingClientRect().height >= 44, target.outerHTML.slice(0, 80));
	await more("Compass", "Move to group…");
	await waitFor(() => assert.ok(document.querySelector("[data-captain-group-choice]") !== null));
	await page.loaded();
	await page.user.click(document.querySelector("[data-captain-group-choice]")!);
	await windowClosed();
	await shows("# Work", "Beacon", "Compass", "# Ungrouped", "Anchor");
	await more("Beacon", "Remove from group");
	await shows("# Work", "Compass", "# Ungrouped", "Anchor", "Beacon");
	await groupMenu(page, "Work", "Remove group");
	await shows("Anchor", "Beacon", "Compass");
});

it("has a restored captain in its group again, and a new one in none", async () => {
	const { page, made } = await opened();
	await elsewhere(page, made, { Work: "Compass", Home: "Anchor Beacon" });
	await shows("# Work", "Compass", "# Home", "Anchor", "Beacon");
	const archive = (archived: boolean) =>
		page.things.setArchived({ workspace: made.Compass!, parent: page.team, archived });
	await archive(true);
	await shows("# Home", "Anchor", "Beacon");
	const { captain } = await makeCaptain(page.team);
	await page.things.renameWorkspace({ workspace: captain, name: "Drift" });
	await shows("# Home", "Anchor", "Beacon", "# Ungrouped", "Drift");
	// Also when others move meanwhile. Its name brings back a group that isn't shown.
	await menuOf(page, "Anchor");
	await pick(page, "Remove from group");
	await shows("# Home", "Beacon", "# Ungrouped", "Anchor", "Drift");
	await newGroup(page, "Drift", "work");
	await shows("# Work", "Drift", "# Home", "Beacon", "# Ungrouped", "Anchor");
	await archive(false);
	await shows("# Work", "Compass", "Drift", "# Home", "Beacon", "# Ungrouped", "Anchor");
});

it("follows another device, closes a sheet with Back, and puts back what can't be kept", async () => {
	const { page, made } = await opened();
	await elsewhere(page, made, { Work: "Anchor" });
	await shows("# Work", "Anchor", "# Ungrouped", "Beacon", "Compass");
	await groupMenu(page, "Work", "Rename…");
	await windowOpen();
	await elsewhere(page, made, { Home: "Anchor" });
	await page.loaded();
	history.back();
	await windowClosed();
	await shows("# Home", "Anchor", "# Ungrouped", "Beacon", "Compass");
	page.calls.refuse(MyPreferences, "set", new Error("The disk is full."));
	await groupMenu(page, "Home", "Remove group");
	await waitFor(() => assert.ok(document.querySelector("[data-captains] [role=alert]") !== null));
	await shows("# Home", "Anchor", "# Ungrouped", "Beacon", "Compass");
	page.calls.refuse(MyPreferences, "set", new Error("The disk is full."));
	await menuOf(page, "Beacon");
	await pick(page, "New group…");
	await windowOpen();
	await page.user.type(field()!, "Later");
	await page.user.keyboard("{Enter}");
	await waitFor(() => assert.ok(document.querySelector("[data-captain-group-sheet] [role=alert]") !== null));
	assert.equal(field()!.value, "Later", "what was typed stays");
});
