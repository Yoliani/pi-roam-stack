// The sidebar's Captains as design C draws them, in a page of a real browser: a captain's one line with its quiet words
// and flag, its crew's rows, and the section's heading.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { askAll, setAbout } from "./captain-world.node.ts";
import { App, itemOf, linkOf, names, opened, PHONE } from "./in-sidebar.tsx";

type Opened = Awaited<ReturnType<typeof opened>>;

async function crewOf({ page, made }: Opened, captain: string, name: string, working: boolean) {
	const by = { kind: "person", person: page.person } as const;
	const row = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: made[captain]!,
		name,
		input: {},
		by,
	});
	if (working)
		await page.things.setFacts({
			row,
			kind: SessionWorkspace.name,
			touchedAt: ids.epochMs(1),
			attention: "working",
			summary: { run: "busy", busy: 1, answeredAt: 1, main: "1" },
		});
	return row;
}

const words = (name: string) => itemOf(name).querySelector("[data-captain-words]")?.textContent ?? "";
const flagOf = (name: string) => itemOf(name).querySelector<HTMLAnchorElement>("[data-captain-asks]");
const rowOf = (row: WorkspaceId) => document.querySelector<HTMLElement>(`[data-captain-crew="${row}"]`);
const press = async ({ page }: Opened, selector: string) =>
	page.user.click(document.querySelector<HTMLElement>(selector)!);
const foldCrew = async ({ page }: Opened, name: string, open: boolean) => {
	const fold = () => itemOf(name).querySelector<HTMLElement>("[data-captain-fold]")!;
	await waitFor(() => assert.ok(fold() !== null));
	if (fold().getAttribute("aria-expanded") !== String(open)) await page.user.click(fold());
};

it("is one line: the name, how many work or what it is for, and a flag for its crew's question", async () => {
	const now = await opened();
	const { page, made } = now;
	await setAbout(made.Anchor!, "Keeps the sign-up working");
	await waitFor(() => assert.equal(words("Anchor"), "Keeps the sign-up working"));
	const session = await crewOf(now, "Anchor", "Migrate", true);
	await waitFor(() => assert.equal(words("Anchor"), "1 at work"));
	await askAll(sessionOf(session), ["Merge it now?"]);
	await waitFor(() => assert.equal(flagOf("Anchor")?.getAttribute("aria-label"), "Merge it now?"));
	assert.match(flagOf("Anchor")!.getAttribute("href") ?? "", new RegExp(session));
	assert.ok(flagOf("Beacon") === null);
	const captain = itemOf("Anchor").firstElementChild!.getBoundingClientRect();
	assert.ok(captain.height <= 34, `one line, ${captain.height}`);
	const name = linkOf("Anchor").querySelector("[data-coding-row-name]")!.getBoundingClientRect();
	const said = itemOf("Anchor").querySelector("[data-captain-words]")!.getBoundingClientRect();
	assert.ok(said.left >= name.right && said.top < name.bottom, "the words stand after the name");
	assert.ok(flagOf("Anchor")!.getBoundingClientRect().left >= said.right);

	// Its crew: the state at the start of each row, and the flag of the one that asks.
	await foldCrew(now, "Anchor", true);
	await waitFor(() => assert.ok(rowOf(session)?.querySelector('[data-session-mark="working"]') !== undefined));
	await waitFor(() => assert.ok(rowOf(session)?.querySelector("[data-captain-flag]")));
	const sign = rowOf(session)!.querySelector("[data-session-mark]")!.getBoundingClientRect();
	const crewName = rowOf(session)!.querySelector("[data-coding-row-name]")!.getBoundingClientRect();
	assert.ok(sign.right <= crewName.left, "the state stands before the name");
	await page.loaded();
});

it("folds the whole section, says what goes on and how many, and keeps the captain on screen in sight", async () => {
	const now = await opened();
	const { page, made } = now;
	const session = await crewOf(now, "Beacon", "Tidy up", false);
	await askAll(sessionOf(session), ["Now?"]);
	await waitFor(() => assert.ok(flagOf("Beacon") !== null));
	const head = () => document.querySelector<HTMLElement>("[data-captain-section-fold]")!;
	const mark = () => head().querySelector<HTMLElement>("[data-captain-section-mark]")?.dataset.captainSectionMark;
	const seen = () =>
		[...document.querySelectorAll<HTMLElement>("[data-captains] [data-captain]")]
			.map((each, at) => (each.checkVisibility() ? names()[at] : undefined))
			.filter(Boolean);
	assert.equal(mark(), undefined);
	await foldCrew(now, "Beacon", true);
	await waitFor(() => assert.ok(rowOf(session) !== null));
	await page.user.click(head());
	await waitFor(() => assert.deepEqual(seen(), []));
	assert.equal(head().getAttribute("aria-expanded"), "false");
	assert.equal(mark(), "asks");
	assert.match(head().textContent ?? "", /3$/);
	assert.ok(rowOf(session) === null, "a folded crew is not mounted");
	await page.loaded();

	page.render(null);
	page.render(<App />);
	await waitFor(() => assert.equal(head()?.getAttribute("aria-expanded"), "false"));
	await page.loaded();
	await press(now, "[data-captain-section-fold]");
	await waitFor(() => assert.deepEqual(seen(), ["Anchor", "Beacon", "Compass"]));
	await page.user.click(linkOf("Beacon"));
	await waitFor(() => assert.ok(location.pathname.includes(made.Beacon!)));
	await page.loaded();
	await press(now, "[data-captain-section-fold]");
	await waitFor(() => assert.deepEqual(seen(), ["Beacon"]));
	await waitFor(() => assert.ok(rowOf(session) !== null, "with its open crew"));
	await page.loaded();
});

it("has rows a finger hits on a phone, and ends a long line before its flag", async () => {
	const now = await opened();
	const { page, made } = now;
	await setAbout(made.Anchor!, "Keeps every single page of the shop working, day and night, all year round");
	await askAll(sessionOf(await crewOf(now, "Anchor", "Migrate", false)), ["Now?"]);
	await waitFor(() => assert.ok(flagOf("Anchor") !== null));
	await page.setViewport(PHONE);
	await page.user.click(await waitFor(() => document.querySelector<HTMLElement>("[data-coding-rail-open]")!));
	await waitFor(() => assert.ok(itemOf("Anchor").checkVisibility()));
	await page.loaded();
	const box = itemOf("Anchor").firstElementChild!.getBoundingClientRect();
	assert.ok(box.height >= 44 && box.height < 50, `${box.height}`);
	const name = linkOf("Anchor").querySelector("[data-coding-row-name]")!;
	assert.ok(name.scrollWidth <= name.clientWidth, "the name stays whole");
	const said = itemOf("Anchor").querySelector<HTMLElement>("[data-captain-words]")!;
	assert.ok(said.scrollWidth > said.clientWidth, "the words end first");
	const flag = flagOf("Anchor")!.getBoundingClientRect();
	assert.ok(flag.right <= box.right && said.getBoundingClientRect().right <= flag.left);
});
