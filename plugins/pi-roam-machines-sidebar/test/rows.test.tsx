// A session's row in the real coding app's sidebar: one line, a second one when there is something to say (it needs you,
// it works or failed, it has a pull request), and a change in one that draws that row alone.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { look } from "./look.ts";
import { pulls, without } from "./pulls.tsx";
import { ask, busySession, facts, folder } from "./world.node.ts";
import { CODING, project, SIDEBAR, session, thisDevice } from "./world.ts";

function Page() {
	return <PageView current page={usePageView()} />;
}

const rowOf = (id: string) => document.querySelector(`[data-machine-session="${id}"]`);
/** The row's second line, where it shows. */
const lineOf = (id: string) => {
	const line = rowOf(id)?.querySelector<HTMLElement>("[data-session-detail]") ?? null;
	return line === null || getComputedStyle(line).display === "none" ? null : line;
};

async function world() {
	const page = await componentPage({ as: "owner", address: CODING, builtIns: SIDEBAR, facets: [look, pulls] });
	const mac = await thisDevice(page);
	const shop = await project(page, "Shop", mac, await folder("shop"));
	const cart = await session(page, shop, "Fix cart", mac);
	const chat = await session(page, page.pi, "First chat", mac);
	// Neither has a pull request, unless a case says so.
	without.clear();
	without.add(cart).add(chat);
	page.render(<Page />);
	await waitFor(() => assert.ok(rowOf(cart) !== null && rowOf(chat) !== null));
	await page.loaded();
	return { page, shop, cart, chat };
}

it("has a session's pull request on its row's second line", async () => {
	const { page, cart, chat } = await world();
	without.delete(cart);
	await facts(cart, {});
	const badge = () => rowOf(cart)!.querySelector("[data-pull-badge]");
	await waitFor(() => assert.ok(badge() !== null));
	assert.equal(badge()!.getAttribute("data-pull-badge"), cart);
	assert.equal(badge()!.getAttribute("data-working"), "false");
	assert.ok(lineOf(cart)?.contains(badge()) === true);
	// Its first line keeps the name and the time (the machine's word there is hidden); a row with nothing to say has no second line.
	assert.match(
		rowOf(cart)!.querySelector("[data-coding-row]")!.closest("a")!.parentElement!.textContent ?? "",
		/^Fix cartThis device(now|\d+[smhd])$/,
	);
	assert.ok(lineOf(chat) === null);
	await facts(cart, { attention: "working" });
	await waitFor(() => assert.equal(badge()!.getAttribute("data-working"), "true"));
	await page.loaded();
});

it("says under a working session what its agent does", async () => {
	const { page, shop } = await world();
	const busy = await busySession(shop, page.person, "Run the tests");
	await waitFor(() => assert.match(lineOf(busy)?.textContent ?? "", /^Running a command/), { timeout: 30_000 });
});

it("has a second line only while there is something to say, and names there that it needs you", async () => {
	const { page, cart, chat } = await world();
	assert.ok(lineOf(cart) === null && lineOf(chat) === null);
	await facts(cart, { attention: "working" });
	await waitFor(() => assert.equal(lineOf(cart)?.getAttribute("data-session-detail"), "working"));
	// It stands also before the agent has said what it does.
	assert.equal(lineOf(cart)?.textContent, "WorkingThis device");
	await facts(cart, {});
	await waitFor(() => assert.ok(lineOf(cart) === null));
	await ask(chat, "Which bank?");
	const flag = () => rowOf(chat)!.querySelector('[data-session-status="asks"]');
	await waitFor(() => assert.equal(flag()?.getAttribute("title"), "Which bank?"));
	assert.equal(lineOf(chat)?.textContent, "Needs youThis device");
	await page.loaded();
});

it("opens the session by a press on the words over its row's link, which drag as the link does", async () => {
	const { page, chat } = await world();
	await ask(chat, "Which bank?");
	const flag = () => rowOf(chat)!.querySelector<HTMLElement>('[data-session-status="asks"]');
	await waitFor(() => assert.ok(flag() !== null));
	await page.loaded();
	const over = flag()!.parentElement!.querySelector<HTMLAnchorElement>("[data-hit]")!;
	const link = rowOf(chat)!.querySelector<HTMLAnchorElement>("a[data-coding-row]")!;
	const carried = (from: Element) => {
		const dataTransfer = new DataTransfer();
		from.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer }));
		return [...dataTransfer.types].sort().map((type) => [type, dataTransfer.getData(type)]);
	};
	assert.deepEqual(carried(over), carried(link));
	const box = flag()!.getBoundingClientRect();
	await page.user.mouse.move({ x: box.left + box.width / 2, y: box.top + box.height / 2 });
	// Its words stand in the tooltip of what lies over them.
	assert.match(over.title, /Which bank\?/);
	await page.user.mouse.down();
	await page.user.mouse.up();
	await waitFor(() => assert.ok(page.moves.at(-1)?.to.includes(chat) === true));
	await page.loaded();
});

it("says under a failed session why it failed", async () => {
	const { page, cart } = await world();
	await facts(cart, { attention: "failed", reason: "the_model_gave_no_answer" });
	await waitFor(() => assert.equal(lineOf(cart)?.getAttribute("data-session-detail"), "failed"));
	assert.equal(lineOf(cart)?.textContent, "the model gave no answerThis device");
	assert.ok(rowOf(cart)!.querySelector('[data-session-mark="failed"]') !== null);
	// A right click under the row's line is still the row's menu.
	await page.loaded();
	await page.user.click(lineOf(cart)!.querySelector("[data-hit]")!, "right");
	await page.screen.findByRole("menuitem", { name: /^Rename/ });
	await page.user.keyboard("{Escape}");
	await page.loaded();
});

it("draws one session's change in its own row alone, and says a count only of a folded project", async () => {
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
	// Open, it says no count: its sessions are in sight.
	const first = () => place().querySelector(":scope > [data-two-lines] > :first-child")!;
	const second = () => place().querySelector(":scope > [data-two-lines] [data-second-line]")!.textContent;
	assert.equal(first().textContent, "Shop");
	await page.user.click(page.screen.getByRole("button", { name: "Hide what is in Shop" }));
	await waitFor(() => assert.ok(rowOf(cart) === null));
	// Folded: the sign of what matters most inside, then how many it holds.
	assert.ok(place().querySelector('[data-inside="working"]') !== null);
	assert.equal(first().textContent, "Shop1");
	assert.equal(second(), "1 chat · shop");
	await page.loaded();
});
