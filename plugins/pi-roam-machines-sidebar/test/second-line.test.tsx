// A row's second line under the pointer: a press anywhere on it opens the session, also of another Pi; and pointed at
// straight, without crossing the first line, ⋯ takes the time's place as on the first one.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { look } from "./look.ts";
import { pulls } from "./pulls.tsx";
import { ask, folder, setMark } from "./world.node.ts";
import { CODING, otherMachine, project, SIDEBAR, session, thisDevice } from "./world.ts";

function Page() {
	return <PageView current page={usePageView()} />;
}

const DESKTOP = { width: 1440, height: 900, phone: false } as const;
const PHONE = { width: 390, height: 844, phone: true } as const;

async function world() {
	const page = await componentPage({ as: "owner", address: CODING, builtIns: SIDEBAR, facets: [look, pulls] });
	const mac = await thisDevice(page);
	const touchedAt = String(Date.now() - 3_600_000);
	await otherMachine(page, "vps", {
		sessions: [
			{ id: "far-working", name: "Reindex", touchedAt, status: "working" },
			{ id: "far-failed", name: "Compare", touchedAt, status: "failed" },
		],
		projects: [],
	});
	// Each has a second line: the stand-in gives every session a pull request.
	const local: string[] = [];
	const chat = await session(page, page.pi, "In Chats", mac);
	local.push(chat);
	let inside = page.pi;
	for (const level of [1, 2]) {
		inside = await project(page, `Level ${level}`, mac, await folder(`line-${level}`), inside);
		local.push(await session(page, inside, `At level ${level}`, mac));
	}
	await ask(chat, "Which bank?");
	const snoozed = await session(page, page.pi, "Away", mac);
	const terms = { kind: "until", at: Date.now(), until: Date.now() + 2 * 86_400_000, answered: 0 };
	await setMark(page.person, snoozed, "edgardo.machines.snooze", JSON.stringify(terms));
	await setMark(page.person, snoozed, "edgardo.machines.snoozed", true);
	local.push(snoozed);
	await page.setViewport(DESKTOP);
	page.render(<Page />);
	await waitFor(
		() => {
			assert.equal(document.querySelectorAll("[data-remote-session] [data-session-detail]").length, 2);
			assert.ok(document.querySelector('[data-session-status="asks"]') !== null);
			assert.ok(document.querySelector("[data-snoozed-count]") !== null);
		},
		{ timeout: 30_000 },
	);
	await page.loaded();
	await page.user.click(page.screen.getByRole("button", { name: /^Snoozed/ }));
	await waitFor(() => assert.ok(document.querySelector("[data-snoozed-until]") !== null));
	await page.loaded();
	return { page, local };
}

const drawer = () => document.querySelector<HTMLElement>("[data-coding-drawer-kept]");
const rowOf = (id: string) =>
	(drawer() ?? document).querySelector<HTMLElement>(`[data-machine-session="${id}"], [data-remote-session="${id}"]`)!;
const lineOf = (id: string) => rowOf(id).querySelector<HTMLElement>("[data-session-detail]")!;
const timeOf = (id: string) => rowOf(id).querySelector("[data-coding-session-time], [data-snoozed-until]")!;
const seen = (part: Element) => part.checkVisibility({ opacityProperty: true, visibilityProperty: true });
const middle = (part: Element) => {
	const box = part.getBoundingClientRect();
	return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
};

/** On a phone the list is its drawer, kept mounted while closed, shown as it stands open. */
async function drawerOpen(page: ComponentPage) {
	await waitFor(() => assert.ok(drawer()?.querySelector("[data-remote-session]") != null));
	await page.loaded();
	for (let each: Element | null = drawer(); each !== null; each = each.parentElement) each.removeAttribute("hidden");
	drawer()!.style.cssText = "transform: none; translate: none; opacity: 1; visibility: visible";
	await page.loaded();
}

for (const size of [DESKTOP, PHONE]) {
	it(`opens another Pi's session by a press anywhere on its second line, ${size.width} px wide`, async () => {
		const { page } = await world();
		await page.setViewport(size);
		for (const id of ["far-working", "far-failed"]) {
			if (size.phone) await drawerOpen(page);
			const row = rowOf(id);
			row.scrollIntoView({ block: "center" });
			const link = row.querySelector<HTMLAnchorElement>("a")!;
			const box = lineOf(id).getBoundingClientRect();
			assert.ok(box.width > 200 && box.height >= 14);
			let missed = 0;
			for (let x = box.left + 1; x < box.right - 1; x++)
				for (const y of [box.top + 1, box.top + box.height / 2, box.bottom - 1])
					if (document.elementFromPoint(x, y)?.closest("a")?.getAttribute("href") !== link.getAttribute("href"))
						missed++;
			assert.equal(missed, 0, `${id}: points of the line that are not its link`);
			// With a modifier held it is the link's own press, for a new tab.
			let pressed: { href: string | null | undefined; shift: boolean } | undefined;
			const take = (event: MouseEvent) => {
				pressed = { href: (event.target as Element).closest("a")?.getAttribute("href"), shift: event.shiftKey };
				event.preventDefault();
				event.stopImmediatePropagation();
			};
			window.addEventListener("click", take, true);
			await page.user.keyboard("{Shift>}");
			await page.user.mouse.move(middle(lineOf(id)));
			await page.user.mouse.down();
			await page.user.mouse.up();
			await page.user.keyboard("{/Shift}");
			window.removeEventListener("click", take, true);
			assert.deepEqual(pressed, { href: link.getAttribute("href"), shift: true });
			await page.user.mouse.down();
			await page.user.mouse.up();
			await waitFor(() => assert.ok(decodeURIComponent(location.search).includes(`/${id}`), location.search));
			await page.loaded();
			history.back();
			await waitFor(() => assert.ok(!location.search.includes("modal"), location.search));
			await page.loaded();
		}
	});
}

it("shows ⋯ in the time's place with the pointer straight on a row's second line", async () => {
	const { page, local } = await world();
	const away = { x: DESKTOP.width - 5, y: DESKTOP.height - 5 };
	/** The row's height, and where its name and everything on its second line stand in it. */
	const places = (id: string) => {
		const top = rowOf(id).getBoundingClientRect().top;
		return [
			rowOf(id),
			rowOf(id).querySelector("[data-coding-row-name], a > span")!,
			...lineOf(id).querySelectorAll("*"),
		]
			.map((part) => {
				const box = part.getBoundingClientRect();
				return [box.left, box.top - top, box.width, box.height].map(Math.round).join(" ");
			})
			.join(" | ");
	};
	for (const id of local) {
		rowOf(id).scrollIntoView({ block: "center" });
		await page.user.mouse.move(away);
		const more = rowOf(id).querySelector("[data-coding-more]")!;
		await waitFor(() => assert.ok(seen(timeOf(id)) && !seen(more)));
		const before = places(id);
		// What it looks like with the pointer on the first line: the second is to do the same.
		await page.user.mouse.move(middle(rowOf(id).querySelector("[data-coding-row-name]")!));
		await waitFor(() => assert.ok(seen(more)));
		const looks = () => `${getComputedStyle(more).color} ${getComputedStyle(rowOf(id)).backgroundColor}`;
		await page.loaded();
		const first = looks();
		await page.user.mouse.move(away);
		await waitFor(() => assert.ok(!seen(more)));
		await page.user.mouse.move(middle(lineOf(id)));
		await waitFor(() => assert.ok(seen(more), `${rowOf(id).textContent}: no ⋯`));
		await waitFor(() => assert.equal(looks(), first));
		assert.ok(!seen(timeOf(id)), `${rowOf(id).textContent}: the time stays`);
		assert.equal(places(id), before);
	}
	// A row of another Pi has no ⋯: its time stays.
	for (const id of ["far-working", "far-failed"]) {
		rowOf(id).scrollIntoView({ block: "center" });
		await page.user.mouse.move(away);
		const before = places(id);
		await page.user.mouse.move(middle(lineOf(id)));
		assert.ok(seen(timeOf(id)));
		assert.equal(places(id), before);
	}
	await page.loaded();
});
