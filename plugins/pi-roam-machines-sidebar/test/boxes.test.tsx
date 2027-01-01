// Nothing in a sidebar row lies over anything else: long machine names, machines out of reach, Spanish, three levels
// deep, with a flag, a pull request and the time. Measured on what the browser paints, on a phone and on a desktop,
// also with the grid Quiet look gives a phone's rows.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { look } from "./look.ts";
import { pulls } from "./pulls.tsx";
import { ask, folder, setMark } from "./world.node.ts";
import { CODING, otherMachine, project, SIDEBAR, session, thisDevice } from "./world.ts";

function Page() {
	return <PageView current page={usePageView()} />;
}

const PHONE = { width: 390, height: 844, phone: true } as const;
const DESKTOP = { width: 1440, height: 900, phone: false } as const;
const UPSTAIRS = "Studio workstation upstairs";
const AWAY = "Travel laptop in the blue bag";

/** Quiet look's grid for a phone's rows, as its `sidebar.css` has it: this plugin's rows stand also under it. */
const LOOKS_GRID = `@media (width < 48rem) {
	:root:root:root :is([data-coding-sidebar], [data-coding-drawer-kept]) [data-coding-rail] {
		& :is([data-machine-session], [data-machine-place], [data-machine-document], [data-captain-crew]) {
			& :has(> :is([data-coding-row], [data-coding-thing])):has(> :first-child:not(a)) {
				grid-template-columns: var(--c-tile, 26px) minmax(0, 1fr) fit-content(60%);
				column-gap: var(--c-gap, 10px);
			}
		}
	}
}`;

const ROWS = "[data-machine-session], [data-remote-session]";
/** A row's time: what ends the end of it, after the machine and the pull request. */
const timeOf = (row: Element) =>
	row.querySelector("[data-on-machine], [data-pull-badge]")?.parentElement?.lastElementChild;

type Box = { readonly of: string; readonly owner: Node; left: number; right: number; top: number; bottom: number };

/** What `at` paints of `rect`: cut by every box around it that cuts; `undefined`: nothing of it is seen. */
function seen(at: Element, rect: DOMRect, of: string, owner: Node): Box | undefined {
	const box = { of, owner, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
	for (let each: Element | null = at; each !== null; each = each.parentElement) {
		const style = getComputedStyle(each);
		if (style.opacity === "0" || style.visibility === "hidden") return undefined;
		if (style.overflowX === "visible") continue;
		const clip = each.getBoundingClientRect();
		box.left = Math.max(box.left, clip.left);
		box.right = Math.min(box.right, clip.right);
		box.top = Math.max(box.top, clip.top);
		box.bottom = Math.min(box.bottom, clip.bottom);
	}
	return box.right - box.left > 0.5 && box.bottom - box.top > 0.5 ? box : undefined;
}

/** Every word and icon of `row`, where it is seen. */
function painted(row: Element): Box[] {
	const boxes: Box[] = [];
	const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
	for (let text = walker.nextNode(); text !== null; text = walker.nextNode()) {
		const range = document.createRange();
		range.selectNodeContents(text);
		const words = text.textContent ?? "";
		for (const rect of range.getClientRects()) {
			const box = seen(text.parentElement!, rect, words, text);
			if (box !== undefined) boxes.push(box);
		}
	}
	for (const icon of row.querySelectorAll("svg")) {
		const box = seen(icon, icon.getBoundingClientRect(), "an icon", icon);
		if (box !== undefined) boxes.push(box);
	}
	return boxes;
}

/** What lies over what, and what reaches past its row. */
function collisions(): string[] {
	const found: string[] = [];
	const rows = [...document.querySelectorAll(`${ROWS}, [data-machine-place] > :first-child`)];
	for (const row of rows) {
		const boxes = painted(row);
		const edges = row.getBoundingClientRect();
		for (const [index, one] of boxes.entries()) {
			if (one.right > edges.right + 0.5 || one.left < edges.left - 0.5)
				found.push(`"${one.of}" past its row: ${row.textContent}`);
			for (const other of boxes.slice(index + 1)) {
				const across = Math.min(one.right, other.right) - Math.max(one.left, other.left);
				const down = Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top);
				if (one.owner !== other.owner && across > 0.5 && down > 0.5)
					found.push(`"${one.of}" over "${other.of}" by ${Math.round(across)} px`);
			}
		}
	}
	return found;
}

/**
 * The names that are left less than a few letters, the flags, badges and times that are cut, and a machine's word that is
 * cut other than by its own ellipsis.
 */
function squeezed(): string[] {
	const found: string[] = [];
	for (const row of document.querySelectorAll(ROWS)) {
		const name = row.querySelector("[data-coding-row-name], a > span")!;
		const words = name.textContent!;
		if (name.getBoundingClientRect().width < Math.min(32, name.scrollWidth)) found.push(`no room for "${words}"`);
		for (const machine of row.querySelectorAll("[data-on-machine]")) {
			const first = machine.firstElementChild!.getBoundingClientRect();
			if (machine.clientWidth > 0 && first.left < machine.getBoundingClientRect().left - 0.5)
				found.push(`the machine's word cut at its start beside "${words}"`);
		}
		const fixed = [
			...row.querySelectorAll("[data-session-status], [data-pull-badge], [data-snooze-back]"),
			timeOf(row),
		];
		for (const kept of fixed) {
			// Pointed at, ⋯ stands where the time is.
			if (kept == null || getComputedStyle(kept).visibility === "hidden") continue;
			const box = kept.getBoundingClientRect();
			const shown = seen(kept, box, "", kept);
			if (shown === undefined || shown.right - shown.left < box.width - 0.5)
				found.push(`${kept.textContent || "the flag"} cut beside "${words}"`);
		}
	}
	return found;
}

async function world(language: string) {
	const page = await componentPage({
		as: "owner",
		address: CODING,
		builtIns: SIDEBAR,
		facets: [look, pulls],
		language,
		...(language === "en" ? {} : { expectErrors: "the app's own words have no Spanish without its translations" }),
	});
	const mac = await thisDevice(page);
	const ago = String(Date.now() - 3_600_000);
	const upstairs = await otherMachine(page, UPSTAIRS, {
		sessions: [{ id: "far-1", name: "Nightly backups of everything", touchedAt: ago }],
		projects: [],
	});
	// A short name beside a long session: it too gives way only by an ellipsis.
	await otherMachine(page, "mini", {
		sessions: [{ id: "far-2", name: "Draw the winter beds and the spring ones too", touchedAt: ago }],
		projects: [],
	});
	const away = await otherMachine(page, AWAY, { sessions: [], projects: [], why: "Connection timed out." });
	const shop = await project(page, "seed-shop with a long name", mac, await folder("shop"));
	const pages = await project(page, "pages of the shop", mac, await folder("pages"), shop);
	const photos = await project(page, "photos for the pages", mac, await folder("photos"), pages);
	const long = "Spring catalogue for the whole year";
	const deep = [
		await session(page, photos, long, upstairs.machine),
		await session(page, photos, "Stock count", away.machine),
		await session(page, photos, "Packing", upstairs.machine),
	];
	await session(page, page.pi, "Plan the move to the new house", away.machine);
	await ask(deep[0]!, "Which pictures?");
	await ask(deep[1]!, "How many?");
	await setMark(page.person, deep[2]!, "edgardo.machines.snooze", JSON.stringify({ kind: "back", why: "time" }));
	await setMark(page.person, deep[2]!, "edgardo.machines.snoozed", true);
	await page.setViewport(DESKTOP);
	page.render(<Page />);
	const word = language === "es" ? "sin conexión" : "offline";
	await waitFor(() => {
		assert.equal(document.querySelectorAll("[data-session-status]").length, 2);
		assert.ok(document.querySelectorAll("[data-pull-badge]").length >= 4);
		assert.ok(document.querySelector("[data-snooze-back]") !== null);
		assert.ok(document.querySelector('[data-remote-session="far-1"]') !== null);
		assert.ok(document.querySelector('[data-remote-session="far-2"]') !== null);
		assert.ok(document.body.textContent!.includes(`${AWAY} ${word}`));
	});
	await page.loaded();
	return page;
}

for (const language of ["en", "es"]) {
	it(`lays nothing over anything else in a row, in ${language}, on a desktop and on a phone`, async () => {
		const page = await world(language);
		const found: Record<string, string[]> = {};
		const measure = (at: string) => {
			const wrong = [...collisions(), ...squeezed()];
			if (wrong.length > 0) found[at] = wrong;
		};
		measure("desktop");
		// Pointed at, ⋯ comes into the row: it lies over nothing either.
		for (const name of [/^Spring catalogue/, /^Stock count/, /^Packing/]) {
			await page.user.hover(page.screen.getByRole("link", { name }));
			measure(`desktop, pointed at ${name.source}`);
		}
		await page.user.hover(document.body);
		// The machine is named in full to a pointer and to a screen reader, however little of it is seen.
		const machine = document.querySelector(`[data-on-machine="${UPSTAIRS}"]`)!;
		const said = [machine.textContent, machine.getAttribute("title")];
		await page.setViewport(PHONE);
		// The drawer is kept mounted while closed, and its button is on the title bar, which is not on this page: shown as
		// it stands open.
		const drawer = () => document.querySelector("[data-coding-drawer-kept]");
		await waitFor(() => assert.ok(drawer()?.querySelector(ROWS) != null));
		await page.loaded();
		for (let each = drawer(); each !== null; each = each.parentElement) each.removeAttribute("hidden");
		assert.ok(painted(drawer()!.querySelector(ROWS)!).length > 2, "the drawer's rows are painted");
		measure("phone");
		const grid = document.head.appendChild(document.createElement("style"));
		grid.textContent = LOOKS_GRID;
		measure("phone, with Quiet look's grid");
		grid.remove();
		assert.deepEqual(found, {});
		assert.deepEqual(said, [UPSTAIRS, UPSTAIRS]);
	});
}

it("keeps the words of a row of a machine out of reach readable, in light and dark", async () => {
	const page = await world("en");
	const paint = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
	/** `color` over what is painted already, then what is there. */
	const over = (color: string, alpha = 1) => {
		paint.globalAlpha = alpha;
		paint.fillStyle = color;
		paint.fillRect(0, 0, 1, 1);
		return [...paint.getImageData(0, 0, 1, 1).data].slice(0, 3);
	};
	const light = (rgb: number[]) => {
		const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
		return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
	};
	const contrast = (words: Element) => {
		const around: Element[] = [];
		for (let each: Element | null = words; each !== null; each = each.parentElement) around.unshift(each);
		const back = () => {
			over("white");
			for (const each of around) over(getComputedStyle(each).backgroundColor);
		};
		back();
		const behind = light(over("transparent"));
		const opacity = around.reduce((all, each) => all * Number(getComputedStyle(each).opacity), 1);
		back();
		const front = light(over(getComputedStyle(words).color, opacity));
		return (Math.max(front, behind) + 0.05) / (Math.min(front, behind) + 0.05);
	};
	for (const scheme of ["light", "dark"] as const) {
		document.documentElement.style.colorScheme = scheme;
		const row = document.querySelector(`[data-on-machine="${AWAY}"]`)!.closest(ROWS)!;
		const words = [...row.querySelectorAll("[data-coding-row-name], [data-on-machine] > span"), timeOf(row)!];
		assert.equal(words.length, 3);
		const low = words.map((each) => [each.textContent, contrast(each)] as const).filter(([, at]) => at < 4.5);
		assert.deepEqual(low, [], scheme);
	}
	await page.loaded();
});
