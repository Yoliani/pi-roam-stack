// The sidebar's Councils in a page of a real browser on a real server: a line for each, the sign of one that discusses,
// the words of one with a new answer, and the fold.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { type CouncilId, CouncilKind, type DiscussionId } from "../contract.ts";
import { COUNCILS_SECTION } from "../rail.tsx";
import { CouncilScreen, READ } from "../screen.tsx";
import { council, discussionsOf, models, put, stop } from "./world.node.ts";

const rows = () => [...document.querySelectorAll<HTMLElement>("[data-council-row]")];
const rowOf = (id: string) => document.querySelector<HTMLElement>(`[data-council-row="${id}"]`);
const sign = (inside: Element | null | undefined) => inside?.querySelector("[data-council-working]") ?? null;
const fold = () => document.querySelector<HTMLElement>("[data-council-fold]")!;

it("says which council discusses, on its line alone, and on the heading while folded", async () => {
	const page = await componentPage({ as: "editor" });
	const { provider } = await models(page.team, page.person, [{ ms: 60_000 }]);
	const first = await council(page.team, page.person, provider);
	const second = await council(page.team, page.person, provider);
	const Section = COUNCILS_SECTION.component;
	page.render(<Section model={undefined as never} root={page.team} />);
	await waitFor(() => assert.equal(rows().length, 2));
	await page.loaded();
	assert.ok(sign(document.body) === null);

	const changed = new Set<string>();
	const watch = new MutationObserver((records) => {
		for (const { target } of records) {
			const row = (target instanceof Element ? target : target.parentElement)?.closest("[data-council-row]");
			changed.add(row?.getAttribute("data-council-row") ?? "outside");
		}
	});
	watch.observe(document.querySelector("[data-councils]")!, {
		attributes: true,
		characterData: true,
		childList: true,
		subtree: true,
	});
	const discussion = await put(page.team, first, "Slow?");
	await waitFor(() => assert.ok(sign(rowOf(first)) !== null), { timeout: 30_000 });
	watch.disconnect();
	assert.deepEqual([...changed], [first]);
	assert.ok(sign(rowOf(second)) === null);
	assert.equal(sign(rowOf(first))!.getAttribute("aria-label"), "Discussing");

	await page.user.click(fold());
	assert.equal(fold().getAttribute("aria-expanded"), "false");
	assert.equal(rows().length, 0);
	assert.ok(sign(fold()) !== null);
	assert.match(fold().textContent!, /^Councils.*2$/);

	await stop(page.team, first, discussion);
	await waitFor(() => assert.ok(sign(fold()) === null), { timeout: 30_000 });
	await page.user.click(fold());
	await waitFor(() => assert.equal(rows().length, 2));
	assert.ok(sign(document.body) === null);
	await page.loaded();
});

const OUTCOME = "## ANSWER\nKeep one.\n\n## AGREED\nNONE\n\n## DISPUTED\nNONE\n\n## SETTLE\nNONE";
const news = (id: string) => /A new answer/.test(rowOf(id)?.textContent ?? "");
const wait = () => new Promise((done) => setTimeout(done, 1_000));

/** The sidebar, and beside it the council's page while `at` says one. */
function Both({ page, thing, at }: { page: ComponentPage; thing: CouncilId; at: DiscussionId | null | undefined }) {
	const Section = COUNCILS_SECTION.component;
	return (
		<>
			<Section model={undefined as never} root={page.team} />
			{at === undefined ? null : <Screen start={at} thing={thing} workspace={page.team} />}
		</>
	);
}
function Screen({ workspace, thing, start }: { workspace: WorkspaceId; thing: CouncilId; start: DiscussionId | null }) {
	const [value, set] = useState(start);
	const hold = useThing(CouncilKind, workspace, thing, READ);
	if (hold.kind !== "ready") return null;
	return (
		<CouncilScreen
			held={hold.held}
			route={{ value, inner: [], go: set, replace: set }}
			thing={thing}
			workspace={workspace}
		/>
	);
}

it("says A new answer to who asked and left, until the page has shown it the outcome", async () => {
	const page = await componentPage({ as: "editor" });
	const { provider } = await models(page.team, page.person, [
		{ when: "## DISPUTED", answer: OUTCOME },
		{ ms: 1_500, answer: "POSITION: Keep." },
	]);
	const thing = await council(page.team, page.person, provider, { rounds: 1 });
	// Answered before this person ever asked: not new to them.
	const other = await council(page.team, null, provider, { rounds: 1 });
	await put(page.team, other, "Theirs?");
	page.render(<Both at={null} page={page} thing={thing} />);
	await page.screen.findByRole("textbox", { name: "What should they discuss?" });
	await page.loaded();
	await page.user.type(page.screen.getByRole("textbox", { name: "What should they discuss?" }), "Mine?");
	await page.loaded();
	await page.user.click(page.screen.getByRole("button", { name: "Start" }));
	await page.screen.findByRole("heading", { name: "Mine?" });
	// Gone before the answer is there.
	page.render(<Both at={undefined} page={page} thing={thing} />);
	await waitFor(() => assert.ok(news(thing)), { timeout: 30_000 });
	assert.equal(news(other), false);
	await page.user.click(fold());
	assert.equal(
		fold().querySelector("[data-council-new-sign] [data-session-mark]")?.getAttribute("data-session-mark"),
		"unread",
	);
	await page.user.click(fold());
	// The sidebar showing it marks nothing, and neither does the council's page, which shows no outcome.
	page.render(<Both at={null} page={page} thing={thing} />);
	await page.screen.findByRole("button", { name: /^Mine\?/ });
	await wait();
	assert.ok(news(thing));
	await page.user.click(page.screen.getByRole("button", { name: /^Mine\?/ }));
	await waitFor(() => assert.equal(news(thing), false), { timeout: 30_000 });
	// One more while the page is open is read as it comes.
	await page.screen.findByRole("textbox", { name: "Ask a follow-up" });
	await page.loaded();
	await page.user.type(page.screen.getByRole("textbox", { name: "Ask a follow-up" }), "And?");
	await page.loaded();
	await page.user.click(page.screen.getByRole("button", { name: "Start" }));
	await waitFor(async () => assert.equal((await discussionsOf(page.team, thing))[0]!.turns, 2));
	await waitFor(() => assert.ok(sign(rowOf(thing)) === null && !news(thing)), { timeout: 30_000 });
	await wait();
	assert.equal(news(thing), false);
	await page.loaded();
});

it("lists them for a viewer, without +, and shows more past its first page", async () => {
	const page = await componentPage({ as: "viewer" });
	const { provider } = await models(page.team, page.person, [{ answer: "POSITION: Quick." }]);
	const made: CouncilId[] = [];
	for (let at = 0; at < 51; at++) made.push(await council(page.team, null, provider));
	const Section = COUNCILS_SECTION.component;
	page.render(<Section model={undefined as never} root={page.team} />);
	await waitFor(() => assert.equal(rows().length, 50), { timeout: 30_000 });
	await page.loaded();
	assert.ok(document.querySelector("[data-council-new]") === null);
	await page.user.click(fold());
	assert.match(fold().textContent!, /50\+$/);
	await page.user.click(fold());
	await page.user.click(await page.screen.findByRole("button", { name: "Show more" }));
	await waitFor(() => assert.equal(rows().length, 51), { timeout: 30_000 });
	assert.equal(new Set(rows().map((row) => row.dataset.councilRow)).size, 51);
	await page.loaded();
});
