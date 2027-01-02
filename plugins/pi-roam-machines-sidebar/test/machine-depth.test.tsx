// The machine's name in the fullest rows: as deep as "Needs you", or a snoozed one's whole return date, and the name can
// stand side by side at all, it stays, and everything else gives way before it. At 390 and 1440 px, with and without a
// look's sizes, and two machines whose names begin alike told apart by what is seen.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { look } from "./look.ts";
import { pulls, without } from "./pulls.tsx";
import { ask, facts, folder, setMark } from "./world.node.ts";
import { CODING, otherMachine, project, SIDEBAR, session, thisDevice } from "./world.ts";

function Page() {
	return <PageView current page={usePageView()} />;
}

const SIZES = [
	{ ...DESKTOP, width: 1440 },
	{ ...PHONE, width: 390 },
] as const;
const MACHINES = ["Vps One", "Vps Two"] as const;
const LEVELS = [1, 2, 3, 4] as const;

/** Quiet look's font, sizes and grid for a phone's rows. The font matters: its words are wider. */
const LOOKS_GRID = `:root:root:root { --semantic-font-family-ui: system-ui, sans-serif; }
:root:root:root { --c-row: 30px; --c-row-two: 46px; --c-tile: 19px; --c-indent: 20px; --c-gap: 8px; }
@media (width < 48rem) {
	:root:root:root { --c-row: 44px; --c-row-two: 60px; --c-tile: 26px; --c-gap: 10px; }
	:root:root:root :is([data-coding-sidebar], [data-coding-drawer-kept]) [data-coding-rail] {
		& :is([data-machine-session], [data-machine-place], [data-machine-document], [data-captain-crew]) {
			& :has(> :is([data-coding-row], [data-coding-thing])):has(> :first-child:not(a)) {
				grid-template-columns: var(--c-tile, 26px) minmax(0, 1fr) fit-content(60%);
				column-gap: var(--c-gap, 10px);

				& > :first-child {
					margin-inline: 0;
					inline-size: var(--c-tile, 26px);
				}
			}
		}
	}
}`;

const drawer = () => document.querySelector<HTMLElement>("[data-coding-drawer-kept]");
const rowOf = (id: string) =>
	(window.innerWidth < 768 ? drawer()! : document.body).querySelector<HTMLElement>(`[data-machine-session="${id}"]`)!;

/** What is seen of the machine's name in `row`: all of it, or `""`. */
function seenName(row: Element): string {
	for (const word of row.querySelectorAll<HTMLElement>("[data-on-machine]")) {
		const name = word.querySelector<HTMLElement>("span > span")!;
		const box = name.getBoundingClientRect();
		const line = word.getBoundingClientRect();
		// Not there, cut by its ellipsis, or wrapped out of sight.
		if (box.width === 0 || name.scrollWidth > name.clientWidth + 1 || box.top > line.bottom - 2) continue;
		let cut = false;
		for (
			let each = name.parentElement;
			each !== null && !each.matches("[data-coding-rail]");
			each = each.parentElement
		) {
			if (getComputedStyle(each).overflowX === "visible") continue;
			const clip = each.getBoundingClientRect();
			cut ||= box.left < clip.left - 1 || box.right > clip.right + 1;
		}
		if (!cut) return name.textContent ?? "";
	}
	return "";
}

/** Whether "Needs you" and the machine's name can stand side by side in `row`'s second line at all. */
function fits(row: Element): boolean {
	const line = row.querySelector<HTMLElement>("[data-session-detail]")!;
	const flag = line.querySelector("[data-session-status]")!.getBoundingClientRect().width;
	const { paddingLeft, paddingRight } = getComputedStyle(line);
	const room = line.getBoundingClientRect().width - parseFloat(paddingLeft) - parseFloat(paddingRight);
	const canvas = document.createElement("canvas").getContext("2d")!;
	canvas.font = getComputedStyle(line).font;
	// The gap, the sign, its gap and the name, with a pixel for rounding.
	return flag + 6 + 12 + 4 + Math.ceil(canvas.measureText("Vps Two").width) + 1 <= room;
}

for (const language of ["en", "es"]) {
	it(`names the machine in the fullest rows and in rows that return when needed, in ${language}`, async () => {
		const page = await componentPage({
			as: "owner",
			address: CODING,
			builtIns: SIDEBAR,
			facets: [look, pulls],
			language,
			...(language === "en" ? {} : { expectErrors: "the app's own words have no Spanish without its translations" }),
		});
		without.clear();
		const mac = await thisDevice(page);
		const machines = [];
		for (const name of MACHINES) machines.push(await otherMachine(page, name, { sessions: [], projects: [] }));
		const full: { readonly id: string; readonly machine: string; readonly level: number }[] = [];
		let inside = page.pi;
		for (const level of LEVELS) {
			inside = await project(page, `Level ${level}`, mac, await folder(`depth-${language}-${level}`), inside);
			for (const [index, name] of MACHINES.entries()) {
				const id = await session(
					page,
					inside,
					`Reconcile the invoices ${level} ${index}`,
					machines[index]!.machine,
				);
				await ask(id, "Pay now?");
				await facts(id, { attention: "working" });
				await setMark(page.person, id, "edgardo.machines.snooze", JSON.stringify({ kind: "back", why: "time" }));
				await setMark(page.person, id, "edgardo.machines.snoozed", true);
				full.push({ id, machine: name, level });
			}
		}
		const later: { readonly id: string; readonly machine: string }[] = [];
		for (const [index, name] of MACHINES.entries()) {
			const id = await session(
				page,
				page.pi,
				`Notes for the whole of next season ${index}`,
				machines[index]!.machine,
			);
			without.add(id);
			const terms = { kind: "until", at: Date.now(), until: 0, answered: 0 };
			await setMark(page.person, id, "edgardo.machines.snooze", JSON.stringify(terms));
			await setMark(page.person, id, "edgardo.machines.snoozed", true);
			later.push({ id, machine: name });
		}
		await page.setViewport(DESKTOP);
		page.render(<Page />);
		await waitFor(
			() => {
				assert.equal(document.querySelectorAll("[data-session-status]").length, full.length);
				assert.equal(document.querySelectorAll("[data-pull-badge]").length, full.length);
				assert.ok(document.querySelector("[data-snoozed-count]") !== null);
			},
			{ timeout: 30_000 },
		);
		await page.loaded();
		await page.user.click(page.screen.getByRole("button", { name: /^(Snoozed|Pospuestas)/ }));
		await waitFor(() => assert.ok(document.querySelector("[data-snoozed-until]") !== null));
		await page.loaded();

		const style = document.head.appendChild(document.createElement("style"));
		const missing: string[] = [];
		for (const size of SIZES) {
			await page.setViewport(size);
			if (size.width < 768) {
				await waitFor(() => assert.ok(drawer()?.querySelector("[data-machine-session]") != null));
				await page.loaded();
				for (let each: Element | null = drawer(); each !== null; each = each.parentElement)
					each.removeAttribute("hidden");
				drawer()!.style.cssText = "transform: none; translate: none; opacity: 1; visibility: visible";
			}
			for (const look of [false, true]) {
				style.textContent = look ? LOOKS_GRID : "";
				await page.loaded();
				const where = `${size.width} px${look ? " with a look" : ""}`;
				for (const { id, machine, level } of full) {
					const row = rowOf(id);
					assert.equal(row.getBoundingClientRect().height, size.width < 768 ? (look ? 60 : 60) : 46);
					const flag = row.querySelector<HTMLElement>("[data-session-status] > span")!;
					assert.ok(flag.scrollWidth <= flag.clientWidth + 1, `${where}: Needs you is cut`);
					if (fits(row) && seenName(row) !== machine) missing.push(`${where}, level ${level}: ${machine}`);
					// Three levels are what the sidebar offers: there is room in them at these widths.
					if (level < 4) assert.ok(fits(row), `${where}: no room at level ${level}`);
				}
				for (const { id, machine } of later) {
					const row = rowOf(id);
					const date = row.querySelector<HTMLElement>("[data-snoozed-until]")!;
					assert.ok(date.scrollWidth <= date.clientWidth + 1, `${where}: the date is cut`);
					assert.equal(row.getBoundingClientRect().height, size.width < 768 ? 44 : 30);
					if (seenName(row) !== machine) missing.push(`${where}, returns when needed: ${machine}`);
				}
			}
		}
		assert.deepEqual(missing, []);
		style.remove();
		await page.loaded();
	});
}
