// The crew's card beside a captain's chat, in a page of a real browser on a real server, in the coding app's own session
// frame: where the card opens, that it stays and that nothing but the person opens it, is the frame's to keep.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { ReadAt, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import type { ComponentProps } from "react";
import { CaptainScreen } from "../captain-screen.tsx";
import { CrewCardOffered } from "../preferences.ts";
import { askAll, keepChecks, makeCaptain } from "./captain-world.node.ts";

const PHONE = { width: 402, height: 874, phone: true };

async function opened() {
	const page = await componentPage({ as: "owner" });
	const { captain, chat } = await makeCaptain(page.team);
	const by = { kind: "person", person: page.person } as const;
	/** A crew session, last at work at `at`; no agent runs here. */
	const member = async (name: string, status: "idle" | "working" | "failed" | "unread", at: number) => {
		const made = { kind: SessionWorkspace.name, workspace: captain, name, input: { model: null }, by };
		const row = await page.things.makeWorkspace(made);
		const [working, failed] = [status === "working", status === "failed"];
		const read = { person: page.person, workspace: row, row, mark: ReadAt.name };
		await page.things.setMark({ ...read, value: status === "unread" ? at - 1 : at });
		await page.things.setFacts({
			row,
			kind: SessionWorkspace.name,
			touchedAt: ids.epochMs(at),
			attention: working ? "working" : failed ? "failed" : "none",
			summary: {
				run: failed ? "failed" : working ? "busy" : "idle",
				...(failed ? { reason: "no_model" } : {}),
				busy: working ? 1 : 0,
				answeredAt: at,
				main: "1",
			},
		});
		return row;
	};
	return { page, captain, chat, member };
}

const show = (page: ComponentPage, captain: WorkspaceId) =>
	page.render(<CaptainScreen {...({ workspace: captain } as ComponentProps<typeof CaptainScreen>)} />);

const card = () => document.querySelector<HTMLElement>("[data-captain-card]");
const cardButton = () => document.querySelector<HTMLElement>("[data-captain-card-button]");
/** The card's groups with the names in them, as they are seen. */
const groups = () =>
	[...(card()?.querySelectorAll<HTMLElement>("[data-captain-group]") ?? [])].map((group) => [
		group.dataset.captainGroup,
		[...group.querySelectorAll("li")].map((one) => one.querySelector("span")?.textContent),
	]);
const pressCard = async (page: ComponentPage) => {
	await waitFor(() => assert.ok(cardButton() !== null));
	await page.loaded();
	await page.user.click(cardButton() as HTMLElement);
};

it("opens only by a press, groups the crew by what it needs, and stays open for the next time", async () => {
	const { page, captain, chat, member } = await opened();
	await member("Old index", "idle", 20);
	await member("Fix the form", "unread", 10);
	await member("Measure", "working", 30);
	await member("Migrate", "failed", 40);
	const asks = await member("Rotate keys", "idle", 50);
	await askAll(sessionOf(asks), ["Rotate them now?", "And the old ones?"]);
	await askAll(chat, ["Merge it?"]);
	show(page, captain);
	await waitFor(() => assert.equal(cardButton()?.getAttribute("aria-pressed"), "false"));
	await page.loaded();
	assert.ok(card() === null, "nothing opens it but the person");
	await pressCard(page);
	const all = [
		["needsYou", ["Storefront", "Rotate keys"]],
		["failed", ["Migrate"]],
		["working", ["Measure"]],
		["done", ["Fix the form", "Old index"]],
	];
	await waitFor(() => assert.deepEqual(groups(), all));
	assert.equal(cardButton()?.getAttribute("aria-pressed"), "true");
	const asking = card()?.querySelector(`[data-captain-member="${asks}"]`);
	assert.match(asking?.textContent ?? "", /And the old ones\? \+1/);
	assert.match(asking?.getAttribute("href") ?? "", new RegExp(asks));
	assert.match(document.querySelector("[data-captain-needs]")?.textContent ?? "", /3/, "answered above the box");
	// Beside the chat, which stays in sight with its message box.
	const [box, beside] = [document.querySelector("[data-message]"), card()].map((one) => one!.getBoundingClientRect());
	assert.ok(box!.width > 300 && beside!.left >= box!.right, `${box!.right} ${beside!.left}`);

	page.render(null);
	show(page, captain);
	await waitFor(() => assert.deepEqual(groups(), all));
	await pressCard(page);
	await waitFor(() => assert.ok(card() === null));
	page.render(null);
	show(page, captain);
	await waitFor(() => assert.equal(cardButton()?.getAttribute("aria-pressed"), "false"));
	await page.loaded();
	assert.ok(card() === null, "closed stays closed");
});

it("follows the crew, and shows a few of many finished sessions", async () => {
	const { page, captain, member } = await opened();
	show(page, captain);
	await pressCard(page);
	await waitFor(() => assert.match(card()?.textContent ?? "", /No crew yet/));
	for (let at = 1; at <= 8; at++) await member(`Done ${at}`, "idle", at);
	await waitFor(() => assert.deepEqual(groups(), [["done", [8, 7, 6, 5, 4].map((at) => `Done ${at}`)]]));
	await page.user.click(page.screen.getByRole("button", { name: "Show all 8 done" }));
	assert.equal(card()?.querySelectorAll("li").length, 8);
});

it("goes from where it stands once it is switched off, with its button", async () => {
	const { page, captain, member } = await opened();
	await member("Measure", "working", 1);
	show(page, captain);
	await pressCard(page);
	await waitFor(() => assert.ok(card() !== null));
	const mine = await page.host.get(MyPreferences, { key: CrewCardOffered.name }, context);
	await mine.set({ version: CrewCardOffered.version, value: false }, context);
	await waitFor(() => assert.ok(card() === null && cardButton() === null));
	assert.ok(document.querySelector("[data-message]") !== null, "the chat stays");
	await mine.set({ version: CrewCardOffered.version, value: true }, context);
	await waitFor(() => assert.equal(cardButton()?.getAttribute("aria-pressed"), "false"));
});

it("opens on a phone from behind the dots, in the chat's place", async () => {
	const { page, captain, chat, member } = await opened();
	await member("Measure", "working", 1);
	await askAll(chat, ["Merge it?"]);
	await page.setViewport(PHONE);
	show(page, captain);
	await page.user.click(await page.screen.findByRole("button", { name: "More about this captain" }));
	await waitFor(() => assert.ok(document.querySelector("[data-captain-card-row]") !== null));
	await page.loaded();
	assert.ok(card() === null && cardButton() === null);
	await page.user.click(document.querySelector("[data-captain-card-row]") as HTMLElement);
	await waitFor(() =>
		assert.deepEqual(groups(), [
			["needsYou", ["Storefront"]],
			["working", ["Measure"]],
		]),
	);
	await waitFor(() => assert.ok(card()?.checkVisibility() && document.querySelector("[role=dialog]") === null));
	await page.user.click(card()?.querySelector("[data-captain-own]") as HTMLElement);
	await waitFor(() =>
		assert.ok(document.querySelector("[data-captain-needs]")?.checkVisibility(), "its question, to answer"),
	);
});

it("says under a session how its checks ended, and that it is from before once the session went on", async () => {
	const { page, captain, member } = await opened();
	const [fixed, quiet, on] = [
		await member("Fix the form", "idle", 30),
		await member("Read the docs", "idle", 20),
		await member("Migrate", "working", 10),
	];
	const none = { entry: 5, passed: 0, failed: 0, unknown: 0, stale: 0, claimed: 0, changed: "no" } as const;
	const at = ids.epochMs(30);
	await keepChecks(captain, { ...none, session: sessionOf(fixed), at, passed: 2, failed: 1, stale: 1 });
	await keepChecks(captain, { ...none, session: sessionOf(quiet), at });
	await keepChecks(captain, { ...none, session: sessionOf(on), at, changed: "yes" });
	show(page, captain);
	await pressCard(page);
	const line = (row: string) => document.querySelector<HTMLElement>(`[data-captain-checks="${row}"]`);
	await waitFor(() =>
		assert.equal(line(fixed)?.textContent, "1 check failed · 2 checks passed · files changed since"),
	);
	assert.ok(line(quiet) === null, "nothing to say");
	assert.equal(line(on)?.textContent, "At its last report: Changed files, no check found");
	assert.equal(line(fixed)?.getAttribute("aria-expanded"), "false");
	await keepChecks(captain, { ...none, entry: 9, session: sessionOf(fixed), at, passed: 3 });
	await waitFor(() => assert.equal(line(fixed)?.textContent, "3 checks passed"));
	await page.user.click(line(fixed) as HTMLElement);
	await waitFor(() => assert.equal(line(fixed)?.getAttribute("aria-expanded"), "true"));
	await waitFor(() => assert.match(card()?.textContent ?? "", /Reading its transcript|can't be read now/));
});
