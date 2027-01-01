// Rows with the least room: long and short machine names, one out of reach, one to five levels deep, a pull request,
// a flag, Back, snoozed and working. Measured on what the browser paints, at a narrow phone, a phone and a desktop, in
// English and Spanish, also under the grid Quiet look gives a phone's rows: nothing leaves a row or lies over anything
// else, ⋯ stays whole, the name keeps a part that reads, and a press on any part opens the session.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { look } from "./look.ts";
import { pulls, without } from "./pulls.tsx";
import { ask, facts, folder, setMark } from "./world.node.ts";
import { CODING, otherMachine, project, SIDEBAR, session, thisDevice } from "./world.ts";

function Page() {
	return <PageView current page={usePageView()} />;
}

const NARROW = { width: 320, height: 700, phone: true } as const;
const PHONE = { width: 390, height: 844, phone: true } as const;
const DESKTOP = { width: 1440, height: 900, phone: false } as const;
const SIZES = { "1440": DESKTOP, "390": PHONE, "320": NARROW } as const;
const UPSTAIRS = "Studio workstation upstairs";
const AWAY = "Travel laptop in the blue bag";

/** Quiet look's sizes and its grid for a phone's rows, as its `look.css` and `sidebar.css` has it: this plugin's rows stand also under it. */
const LOOKS_GRID = `:root:root:root { --c-row: 30px; --c-tile: 19px; --c-indent: 20px; --c-gap: 8px; }
@media (width < 48rem) {
	:root:root:root { --c-row: 44px; --c-tile: 26px; --c-gap: 10px; }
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
		// What the list scrolls away is still there: measured as if in view.
		if (style.overflowY === "auto" || style.overflowY === "scroll") continue;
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

/** Words seen only in part, other than by an ellipsis: a number or a time cut so reads as another. */
function halved(): string[] {
	const found: string[] = [];
	for (const row of rows()) {
		const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
		for (let text = walker.nextNode(); text !== null; text = walker.nextNode()) {
			const at = text.parentElement!;
			if (getComputedStyle(at).textOverflow === "ellipsis") continue;
			const range = document.createRange();
			range.selectNodeContents(text);
			for (const rect of range.getClientRects()) {
				const box = seen(at, rect, "", text);
				if (box !== undefined && box.right - box.left < rect.width - 1)
					found.push(`"${text.textContent}" cut to ${Math.round(box.right - box.left)} px: ${row.textContent}`);
			}
		}
		// Nor is a sign or a dot cut through.
		const signs =
			"[data-pull-badge] svg, [data-checks], [data-session-status] svg, [data-snooze-back] svg, [data-on-machine] > svg";
		for (const sign of row.querySelectorAll(signs)) {
			const rect = sign.getBoundingClientRect();
			const box = seen(sign, rect, "", sign);
			if (box !== undefined && box.right - box.left < rect.width - 1)
				found.push(`a sign cut to ${Math.round(box.right - box.left)} px: ${row.textContent}`);
		}
	}
	return found;
}

/**
 * What is there where the room is: a long machine name beside a short session name, and a pull request's glyph
 * and checks' dot down to three levels in.
 */
function missing(): string[] {
	const found: string[] = [];
	for (const row of rows()) {
		const level = Number(row.closest("[data-level]")?.getAttribute("data-level") ?? 0);
		const word = row.querySelector("[data-on-machine] > span");
		if (word !== null && nameOf(row).textContent === "Disk") {
			const { whole, seen: wide } = widths(word);
			// All the row's end has: it leaves a name's 6rem, also beside a shorter one.
			if (wide < Math.min(whole - 1, window.innerWidth > 320 ? 80 : 40))
				found.push(`${Math.round(wide)} of ${Math.round(whole)} px of the machine beside "Disk"`);
		}
		// A name is not cut while there is room beside it: a row with its time alone gives the name all but that.
		const name = nameOf(row);
		const clock = row.querySelector("[data-coding-session-time]");
		if (
			clock !== null &&
			row.querySelector("[data-pull-badge], [data-on-machine], [data-session-status], [data-snooze-back]") === null
		) {
			const { whole, seen: wide } = widths(name);
			const room = clock.getBoundingClientRect().left - name.getBoundingClientRect().left;
			if (wide < whole - 1 && room - wide > 24)
				found.push(`"${name.textContent}" cut with ${Math.round(room - wide)} px free`);
		}
		// The machine and the time are two words.
		const time = row.querySelector("[data-coding-session-time]");
		const machine = row.querySelector("[data-on-machine]");
		if (time !== null && machine !== null && time.previousElementSibling !== null) {
			const right = seen(time, time.getBoundingClientRect(), "", time);
			const left = seen(machine, machine.getBoundingClientRect(), "", machine);
			if (right !== undefined && left !== undefined && right.left - left.right < 2)
				found.push(`the machine and the time run together: ${row.textContent}`);
		}
		// Deeper in a narrow list there is no room for them beside any name at all; beside a flag, which goes last, they
		// give way to it.
		if (level > (window.innerWidth > 320 ? 3 : 2) || row.querySelector("[data-session-status]") !== null) continue;
		for (const sign of row.querySelectorAll("[data-pull-badge] svg, [data-checks]"))
			if (seen(sign, sign.getBoundingClientRect(), "", sign) === undefined)
				found.push(`a pull request's sign gone: ${row.textContent}`);
	}
	return found;
}

/**
 * A row that needs the person shows it: its flag whole, at every level and width. It is the last to go, so beside Back's sign or a pull request's it is there too, and Back's sign goes before those.
 */
function flags(): string[] {
	const found: string[] = [];
	const whole = (sign: Element | null) => {
		if (sign === null) return false;
		const rect = sign.getBoundingClientRect();
		const box = seen(sign, rect, "", sign);
		return box !== undefined && box.right - box.left >= rect.width - 1;
	};
	for (const row of rows()) {
		const flag = row.querySelector("[data-session-status] svg");
		if (flag === null) continue;
		const badge = row.querySelector("[data-pull-badge] svg");
		const back = whole(row.querySelector("[data-snooze-back] svg"));
		if (!whole(flag)) found.push(`no flag: ${nameOf(row).textContent}`);
		if (!whole(flag) && (back || whole(badge))) found.push(`signs outlive the flag: ${nameOf(row).textContent}`);
		if (back && badge !== null && !whole(badge))
			found.push(`Back outlives the pull request: ${nameOf(row).textContent}`);
	}
	return found;
}

const more = (row: Element) => row.querySelector("[data-coding-more]");
const nameOf = (row: Element) => row.querySelector("[data-coding-row-name], a > span:first-child")!;
const drawer = () => document.querySelector<HTMLElement>("[data-coding-drawer-kept]");
const rows = () => [...(drawer() ?? document).querySelectorAll(ROWS)];

/** How wide `name` is whole, and how much of it is seen: its box alone doesn't say what is cut. */
function widths(name: Element): { whole: number; seen: number } {
	const range = document.createRange();
	range.selectNodeContents(name);
	const part = seen(name, name.getBoundingClientRect(), "", name);
	return { whole: range.getBoundingClientRect().width, seen: part === undefined ? 0 : part.right - part.left };
}

/** What gives way to a name, but the signs that stay: a pull request's glyph and dot, Back's sign. */
const MAY_GO =
	"[data-on-machine] > span, [data-snooze-back] > span, [data-pull-badge] > span:not([data-checks]), [data-coding-session-time]";

/** ⋯ whole in its row, nothing to scroll sideways, and how much of each name is left. */
function fits(pointed?: Element): string[] {
	const found: string[] = [];
	const scrolls = new Set<Element>();
	for (const row of rows()) {
		const edges = row.getBoundingClientRect();
		const dots = more(row)?.getBoundingClientRect();
		if (dots !== undefined && (dots.width < 20 || dots.left < edges.left - 0.5 || dots.right > edges.right + 0.5))
			found.push(`⋯ out of its row: ${row.textContent}`);
		for (let each = row.parentElement; each !== null; each = each.parentElement) scrolls.add(each);
		const name = nameOf(row);
		// 6rem, or the whole name. Less only where the row can't give it: once all that may go has gone.
		const { whole, seen: wide } = widths(name);
		// About 6rem: a picture's column and a gap may take a few pixels of it. Pointed at, ⋯ may take its own from it.
		if (wide >= Math.min(row === pointed ? 68 : 92, whole) - 0.5) continue;
		const timeStays = row.querySelector("[data-session-status], [data-snooze-back]") === null;
		const kept = [...row.querySelectorAll(MAY_GO)].filter((part) => {
			if (timeStays && part.closest("[data-coding-session-time]") !== null) return false;
			const box = seen(part, part.getBoundingClientRect(), "", part);
			return box !== undefined && box.right - box.left > 1;
		});
		if (kept.length > 0)
			found.push(
				`${Math.round(wide)} px of "${name.textContent}" beside ${kept.map((part) => part.textContent || "the flag").join(", ")}`,
			);
	}
	for (const each of scrolls)
		if (getComputedStyle(each).overflowX !== "visible" && each.scrollWidth > each.clientWidth)
			found.push(`the list scrolls sideways by ${each.scrollWidth - each.clientWidth} px`);
	return found;
}

/** The parts of a row that are no link or button of their own. */
const PARTS =
	"[data-on-machine], [data-session-status], [data-snooze-back], [data-snoozed-until], [data-coding-session-time], [data-session-detail] > span";

/**
 * Presses the middle of every part of every row, with the mouse, and says which did not lead where the row's name does.
 * Nothing is opened: the press is taken before the app has it. `kinds`: what of `PARTS` was pressed at least once.
 */
async function presses(page: ComponentPage): Promise<{ kinds: Set<string>; wrong: string[] }> {
	let to: string | null | undefined;
	let held = false;
	const take = (event: MouseEvent) => {
		to = (event.target as Element).closest("a")?.getAttribute("href");
		held = event.shiftKey;
		event.preventDefault();
		event.stopImmediatePropagation();
	};
	window.addEventListener("click", take, true);
	const press = async (part: Element) => {
		const box = seen(part, part.getBoundingClientRect(), "", part);
		if (box === undefined || box.right - box.left < 4) return false;
		await page.user.mouse.move({ x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 });
		await page.user.mouse.down();
		await page.user.mouse.up();
		return true;
	};
	const wrong: string[] = [];
	const kinds = new Set<string>();
	let modified = false;
	try {
		for (const row of rows()) {
			row.scrollIntoView({ block: "center" });
			const href = row.querySelector("a[data-coding-row], a:not([aria-hidden])")!.getAttribute("href");
			// Where the parts stand with the pointer on the row: on a desktop ⋯ has the time's place then.
			const name = nameOf(row).getBoundingClientRect();
			await page.user.mouse.move({ x: name.left + 4, y: name.top + name.height / 2 });
			// What is a link or a button of its own stays on top of it.
			for (const own of row.querySelectorAll("[data-pull-badge], [data-coding-more], [data-bring-back]")) {
				const box = seen(own, own.getBoundingClientRect(), "", own);
				if (box === undefined) continue;
				const top = document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2);
				if (top === null || !own.contains(top))
					wrong.push(
						`${own.getAttribute("aria-label") ?? "the badge"} of "${nameOf(row).textContent}" is covered`,
					);
			}
			for (const part of row.querySelectorAll(PARTS)) {
				to = undefined;
				if (!(await press(part))) continue;
				kinds.add(PARTS.split(", ").find((kind) => part.matches(kind))!);
				if (to !== href) wrong.push(`${part.textContent || "the flag"} of "${nameOf(row).textContent}" → ${to}`);
				// With a modifier held it is still the link's own press, for a new tab.
				if (modified) continue;
				await page.user.keyboard("{Shift>}");
				await press(part);
				await page.user.keyboard("{/Shift}");
				modified = true;
				if (!held || to !== href) wrong.push("the modifier was lost");
			}
		}
	} finally {
		window.removeEventListener("click", take, true);
	}
	return { kinds, wrong };
}

/** Five projects, each in the one before, and in each a row of every kind. */
async function world(language: string) {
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
	const ago = String(Date.now() - 3_600_000);
	const upstairs = await otherMachine(page, UPSTAIRS, {
		sessions: [{ id: "far-1", name: "Nightly backups of everything", touchedAt: ago }],
		projects: [],
	});
	const mini = await otherMachine(page, "mini", {
		sessions: [{ id: "far-2", name: "Draw the winter beds and the spring ones too", touchedAt: ago }],
		projects: [],
	});
	const away = await otherMachine(page, AWAY, { sessions: [], projects: [], why: "Connection timed out." });
	let inside = page.pi;
	for (let level = 1; level <= 5; level++) {
		inside = await project(page, `Level ${level}`, mac, await folder(`level-${level}`), inside);
		/** A session here on `machine`, with what `state` names. */
		const row = async (name: string, machine: typeof mac, state: string) => {
			const made = await session(page, inside, `${name} at level ${level}`, machine);
			if (!state.includes("pull")) without.add(made);
			if (state.includes("flag")) await ask(made, "Merge now?");
			if (state.includes("back")) {
				const back = JSON.stringify({ kind: "back", why: "time" });
				await setMark(page.person, made, "edgardo.machines.snooze", back);
				await setMark(page.person, made, "edgardo.machines.snoozed", true);
			}
			if (state.includes("working")) await facts(made, { attention: "working" });
		};
		await row("Fix the cart totals", upstairs.machine, "pull flag back");
		await row("Fix the checkout", away.machine, "pull flag back");
		await row("Fix the basket", mini.machine, "pull flag");
		await row("Fix the orders", mac, "pull back");
		await row("Fix the mails", upstairs.machine, "pull working");
		await row("Fix the prices", away.machine, "flag");
		await row("Fix the labels", upstairs.machine, "");
		await row("Fix the stock", mac, "pull");
	}
	// A long name and nothing but its time.
	without.add(await session(page, page.pi, "Plan the summer holiday of the whole family", mac));
	// A short name, and room for the whole of the machine's.
	without.add(await session(page, page.pi, "Disk", upstairs.machine));
	const later = await session(page, page.pi, "Renew the domain of the shop", upstairs.machine);
	const terms = { kind: "until", at: Date.now(), until: Date.now() + 2 * 86_400_000, answered: 0 };
	await setMark(page.person, later, "edgardo.machines.snooze", JSON.stringify(terms));
	await setMark(page.person, later, "edgardo.machines.snoozed", true);
	await page.setViewport(DESKTOP);
	page.render(<Page />);
	await waitFor(
		() => {
			assert.equal(document.querySelectorAll("[data-session-status]").length, 20);
			assert.equal(document.querySelectorAll("[data-snooze-back]").length, 15);
			assert.equal(document.querySelectorAll('[data-session-detail="working"]').length, 5);
			assert.ok(document.querySelector("[data-snoozed-count]") !== null);
			assert.ok(document.querySelector('[data-remote-session="far-2"]') !== null);
		},
		{ timeout: 30_000 },
	);
	await page.loaded();
	// Not while rows still come in above it.
	page.screen.getByRole("button", { name: /^(Snoozed|Pospuestas)/ }).scrollIntoView({ block: "center" });
	await page.loaded();
	await page.user.click(page.screen.getByRole("button", { name: /^(Snoozed|Pospuestas)/ }));
	await waitFor(() => assert.ok(document.querySelector("[data-snoozed-until]") !== null));
	await page.loaded();
	return page;
}

/** The list at `size`: on a phone its drawer, kept mounted while closed, shown as it stands open. */
async function at(page: ComponentPage, size: keyof typeof SIZES) {
	await page.setViewport(SIZES[size]);
	if (SIZES[size].phone) {
		await waitFor(() => assert.ok(drawer()?.querySelector(ROWS) != null));
		await page.loaded();
		for (let each: Element | null = drawer(); each !== null; each = each.parentElement)
			each.removeAttribute("hidden");
		drawer()!.style.cssText = "transform: none; translate: none; opacity: 1; visibility: visible";
		await page.loaded();
	}
	assert.ok(painted(rows()[0]!).length > 2, "the rows are painted");
}

for (const language of ["en", "es"]) {
	it(`keeps every part of a row inside it, whole ⋯ and a name that reads, in ${language}`, async () => {
		const page = await world(language);
		const found: Record<string, string[]> = {};
		const measure = (where: string, pointed?: Element) => {
			const wrong = [...fits(pointed), ...halved(), ...collisions(), ...missing(), ...flags()];
			if (wrong.length > 0) found[where] = wrong.slice(0, 60);
		};
		for (const size of ["1440", "390", "320"] as const) {
			await at(page, size);
			measure(size);
			const style = document.head.appendChild(document.createElement("style"));
			style.textContent = LOOKS_GRID;
			measure(`${size} with Quiet look's grid`);
			style.remove();
			if (size !== "1440") continue;
			for (const name of [
				"cart totals at level 1",
				"checkout at level 3",
				"basket at level 5",
				"labels at level 2",
			]) {
				const link = page.screen.getByRole("link", { name: new RegExp(`^Fix the ${name}`) });
				const row = link.closest(ROWS)!;
				/** The signs of the row's end that are seen: none of them goes for the pointer. */
				const there = () =>
					[
						...row.querySelectorAll("[data-pull-badge] svg, [data-session-status] svg, [data-snooze-back] svg"),
					].filter((sign) => seen(sign, sign.getBoundingClientRect(), "", sign) !== undefined).length;
				await page.user.hover(document.body);
				const before = there();
				await page.user.hover(link);
				measure(`pointed at ${name}`, row);
				if (there() < before) found[`gone under the pointer: ${name}`] = [`${before} → ${there()}`];
			}
			await page.user.hover(document.body);
		}
		await at(page, "1440");
		// One level in, on a desktop, the signs that stay are all there.
		for (const row of rows()) {
			if (row.closest("[data-level]")?.getAttribute("data-level") !== "1") continue;
			for (const sign of row.querySelectorAll(
				"[data-pull-badge] svg, [data-checks], [data-session-status] svg, [data-snooze-back] svg",
			))
				if (seen(sign, sign.getBoundingClientRect(), "", sign) === undefined)
					found[`a sign gone: ${row.textContent}`] = ["hidden"];
		}
		assert.deepEqual(found, {});
		// The machine is named in full to a pointer and to a screen reader, however little of it is seen.
		const machine = document.querySelector(`[data-on-machine="${UPSTAIRS}"]`)!;
		assert.deepEqual([machine.textContent, machine.getAttribute("title")], [UPSTAIRS, UPSTAIRS]);
	});
}

for (const size of ["1440", "390", "320"] as const) {
	it(`opens the session by a press on any part of its row, ${size} px wide`, async () => {
		const page = await world("en");
		await at(page, size);
		const { kinds, wrong } = await presses(page);
		assert.deepEqual(wrong.slice(0, 60), []);
		// On a desktop ⋯ has the time's place while the row is pointed at: only a row without ⋯, another Pi's, has its
		// time to press.
		const there = PARTS.split(", ").filter((kind) => size !== "1440" || kind !== "[data-coding-session-time]");
		if (size === "1440") kinds.delete("[data-coding-session-time]");
		assert.deepEqual([...kinds].sort(), there.sort(), "every kind of part was pressed");
		await page.loaded();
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
		const row = [...document.querySelectorAll(`[data-on-machine="${AWAY}"]`)]
			.map((each) => each.closest(ROWS)!)
			.find((each) => each.textContent!.startsWith("Fix the prices"))!;
		const words = [
			...row.querySelectorAll("[data-coding-row-name], [data-on-machine] > span, [data-coding-session-time]"),
		];
		assert.equal(words.length, 3);
		const low = words.map((each) => [each.textContent, contrast(each)] as const).filter(([, at]) => at < 4.5);
		assert.deepEqual(low, [], scheme);
	}
	await page.loaded();
});
