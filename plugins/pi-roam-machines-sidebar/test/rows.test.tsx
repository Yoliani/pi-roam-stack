// A session's row in the real coding app's sidebar: one line, a second one only while it works or failed, the flag of one
// that asks, and a change in one that draws that row alone.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { look } from "./look.ts";
import { ask, facts, folder } from "./world.node.ts";
import { CODING, project, SIDEBAR, session, thisDevice } from "./world.ts";

function Page() {
	return <PageView current page={usePageView()} />;
}

const rowOf = (id: string) => document.querySelector(`[data-machine-session="${id}"]`);
const lineOf = (id: string) => rowOf(id)?.querySelector("[data-session-detail]") ?? null;

async function world() {
	const page = await componentPage({ as: "owner", address: CODING, builtIns: SIDEBAR, facets: [look] });
	const mac = await thisDevice(page);
	const shop = await project(page, "Shop", mac, await folder("shop"));
	const cart = await session(page, shop, "Fix cart", mac);
	const chat = await session(page, page.pi, "First chat", mac);
	page.render(<Page />);
	await waitFor(() => assert.ok(rowOf(cart) !== null && rowOf(chat) !== null));
	await page.loaded();
	return { page, shop, cart, chat };
}

it("is one line, with a second one only while it works, and a flag while it asks", async () => {
	const { page, cart, chat } = await world();
	assert.ok(lineOf(cart) === null && lineOf(chat) === null);
	await facts(cart, { attention: "working" });
	await waitFor(() => assert.equal(lineOf(cart)?.getAttribute("data-session-detail"), "working"));
	// It stands also before the agent has said what it does.
	assert.equal(lineOf(cart)?.textContent, "Working");
	await facts(cart, {});
	await waitFor(() => assert.ok(lineOf(cart) === null));
	assert.ok(rowOf(chat)!.querySelector('[data-session-status="asks"]') === null);
	await ask(chat, "Which bank?");
	const flag = () => rowOf(chat)!.querySelector('[data-session-status="asks"]');
	await waitFor(() => assert.equal(flag()?.getAttribute("title"), "Which bank?"));
	assert.ok(lineOf(chat) === null, "a question takes no line");
	await page.loaded();
});

it("says under a failed session why it failed", async () => {
	const { page, cart } = await world();
	await facts(cart, { attention: "failed", reason: "the_model_gave_no_answer" });
	await waitFor(() => assert.equal(lineOf(cart)?.getAttribute("data-session-detail"), "failed"));
	assert.equal(lineOf(cart)?.textContent, "the model gave no answer");
	assert.ok(rowOf(cart)!.querySelector('[data-session-mark="failed"]') !== null);
	await page.loaded();
});

it("draws one session's change in its own row alone, and says a folded project's count", async () => {
	const { page, shop, cart, chat } = await world();
	const sidebar = document.querySelector("[data-machines-ready]")!;
	const elsewhere: string[] = [];
	const watch = new MutationObserver((records) => {
		for (const { target } of records) {
			const at = target instanceof Element ? target : target.parentElement;
			if (at?.closest(`[data-machine-session="${cart}"]`) === null) elsewhere.push(at.outerHTML.slice(0, 200));
		}
	});
	watch.observe(sidebar, { subtree: true, childList: true, attributes: true, characterData: true });
	await facts(cart, { attention: "working" });
	await waitFor(() => assert.ok(lineOf(cart) !== null));
	await page.loaded();
	watch.disconnect();
	assert.deepEqual(elsewhere, []);
	assert.ok(rowOf(chat) !== null);
	const place = () => document.querySelector(`[data-machine-place="${shop}"]`)!;
	await page.user.click(page.screen.getByRole("button", { name: "Hide what is in Shop" }));
	await waitFor(() => assert.ok(rowOf(cart) === null));
	// Folded: the sign of what matters most inside, then how many it holds.
	assert.ok(place().querySelector('[data-inside="working"]') !== null);
	assert.equal(place().textContent, "Shop1");
	await page.loaded();
});
