// The sidebar's Councils in a page of a real browser on a real server: a line for each, the sign of one that discusses,
// and the fold.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { COUNCILS_SECTION } from "../rail.tsx";
import { council, models, put, stop } from "./world.node.ts";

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
