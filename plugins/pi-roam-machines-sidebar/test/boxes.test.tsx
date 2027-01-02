// The sidebar's rows by what the browser paints, at a narrow phone, a phone and a desktop, in English and Spanish, also
// under the grid and sizes of Quiet look, one to five levels deep: the first line has the sign, the name, the time and ⋯;
// a second line stands there by what the row has, never by its width; nothing leaves a row or lies over anything else;
// pointed at, only ⋯ and the time change; and a press anywhere on a row opens it, never brings a snoozed one back.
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
const LOOKS_GRID = `:root:root:root { --c-row: 30px; --c-row-two: 46px; --c-tile: 19px; --c-indent: 20px; --c-gap: 8px; }
@media (width < 48rem) {
	:root:root:root { --c-row: 44px; --c-row-two: 60px; --c-tile: 26px; --c-gap: 10px; }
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

/** After the page has laid out again and the second lines are fitted to it. */
const fitted = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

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

/** How wide `name` is whole, and how much of it is seen: its box alone doesn't say what is cut. */
function widths(name: Element): { whole: number; seen: number } {
	const range = document.createRange();
	range.selectNodeContents(name);
	const part = seen(name, name.getBoundingClientRect(), "", name);
	return { whole: range.getBoundingClientRect().width, seen: part === undefined ? 0 : part.right - part.left };
}

/** A pixel or less is no cut. */
const whole = (part: Element | null): boolean => {
	if (part === null) return false;
	const rect = part.getBoundingClientRect();
	const box = seen(part, rect, "", part);
	return box !== undefined && box.right - box.left >= rect.width - 1;
};
const gone = (part: Element | null) =>
	part !== null && seen(part, part.getBoundingClientRect(), "", part) === undefined;
const shown = (part: Element | null): part is HTMLElement =>
	part !== null && seen(part, part.getBoundingClientRect(), "", part) !== undefined;

const more = (row: Element) => row.querySelector("[data-coding-more]");
const nameOf = (row: Element) => row.querySelector("[data-coding-row-name], a > span:first-child")!;
const drawer = () => document.querySelector<HTMLElement>("[data-coding-drawer-kept]");
const rows = () => [...(drawer() ?? document).querySelectorAll(ROWS)];
/** The row's second line, where it shows. */
const second = (row: Element) => {
	const line = row.querySelector<HTMLElement>("[data-session-detail]");
	return line === null || line.getBoundingClientRect().height === 0 ? null : line;
};
const timeOf = (row: Element) => row.querySelector("[data-coding-session-time], [data-snoozed-until]");
const levelOf = (row: Element) => Number(row.closest("[data-level]")?.getAttribute("data-level") ?? 0);

/** What of the rule a row breaks. `pointed`: the row the pointer is on, whose time ⋯ takes. */
function broken(pointed?: Element): string[] {
	const found: string[] = [];
	const narrow = window.innerWidth <= 320;
	const scrolls = new Set<Element>();
	for (const row of rows()) {
		const name = nameOf(row);
		const says = (what: string) => found.push(`${what}: ${name.textContent}`);
		const edges = row.getBoundingClientRect();
		for (let each = row.parentElement; each !== null; each = each.parentElement) scrolls.add(each);
		const dots = more(row)?.getBoundingClientRect();
		if (dots !== undefined && (dots.width < 20 || dots.left < edges.left - 0.5 || dots.right > edges.right + 0.5))
			says("⋯ out of its row");
		const line = second(row);
		const far = row.matches("[data-remote-session]");
		const flag = row.querySelector("[data-session-status]");
		const badge = row.querySelector("[data-pull-badge]");
		const back = row.querySelector("[data-snooze-back]");
		const doing = row.querySelector<HTMLElement>("[data-rest] > span:not([data-snooze-back])");
		// A second line by what the row has, and then it is one line more.
		const has = flag !== null || badge !== null || back !== null || doing !== null;
		if (has !== (line !== null)) says(has ? "no second line" : "a second line for nothing");
		if (row.querySelectorAll("[data-session-detail]").length > 1) says("more than two lines");
		const base = window.innerWidth < 768 ? 44 : 30;
		if (!far && Math.abs(edges.height - (has ? base + 16 : base)) > 1.5) says(`${edges.height} px high`);
		// The first line: the name, the time or date, and the machine only where there is no second line.
		const time = timeOf(row);
		if (time !== null && row !== pointed && !whole(time)) says("no whole time or date");
		if (time !== null && line !== null && line.contains(time)) says("the time is not on the first line");
		for (const part of [flag, badge, back, doing])
			if (part !== null && line !== null && !line.contains(part)) says("something else on the first line");
		const words = [...row.querySelectorAll("[data-on-machine]")].filter((word) => shown(word));
		if (line !== null && words.some((word) => !line.contains(word))) says("the machine on the first line");
		const { whole: all, seen: wide } = widths(name);
		// (Five levels deep at 320 px the machine's sign and the time leave it 12 px.)
		if (wide < Math.min(narrow && levelOf(row) > 4 ? 12 : 24, all) - 0.5) says(`${Math.round(wide)} px of the name`);
		if (line === null && words.length === 0 && time !== null && wide < all - 1) {
			const room = time.getBoundingClientRect().left - name.getBoundingClientRect().left;
			if (room - wide > 24) says(`the name cut with ${Math.round(room - wide)} px free`);
		}
		if (line === null) continue;
		// "Needs you" is whole.
		if (flag !== null) for (const part of flag.children) if (!whole(part)) says("Needs you is not whole");
		// What goes first has gone before what goes after it: Back's word, the count, the number, what it does by its
		// ellipsis, and the machine's word last.
		const machine = line.querySelector("[data-on-machine] > span");
		if (machine !== null && !shown(line.querySelector("[data-on-machine] > svg"))) says("no sign of the machine");
		const word = back?.querySelector("span") ?? null;
		const [number, ...counts] = badge === null ? [] : [...badge.querySelectorAll(":scope > span:not([data-checks])")];
		const machineCut = machine !== null && !shown(machine);
		const cut = doing !== null && doing.scrollWidth > doing.clientWidth + 1;
		const numberGone = number !== undefined && gone(number);
		if (shown(word) && (counts.some(gone) || numberGone || cut || machineCut))
			says("Back's word stays while others give way");
		if (counts.some((count) => shown(count)) && (numberGone || cut || machineCut))
			says("the count stays while others give way");
		if (shown(number ?? null) && (cut || machineCut)) says("the number stays while others give way");
	}
	for (const each of scrolls)
		if (getComputedStyle(each).overflowX !== "visible" && each.scrollWidth > each.clientWidth)
			found.push(`the list scrolls sideways by ${each.scrollWidth - each.clientWidth} px`);
	return found;
}

/** Signs and words seen only in part, other than by an ellipsis: a number cut so reads as another. */
function halved(): string[] {
	const found: string[] = [];
	for (const row of rows()) {
		const parts =
			"[data-pull-badge] svg, [data-checks], [data-pull-badge] > span, [data-session-status] > *, [data-snooze-back] svg, [data-snooze-back] > span, [data-on-machine] > svg, [data-coding-session-time], [data-snoozed-until]";
		for (const part of row.querySelectorAll(parts))
			if (shown(part) && !whole(part))
				found.push(
					`cut through: ${part.textContent || part.parentElement!.getAttributeNames().join(" ")} in ${nameOf(row).textContent}`,
				);
	}
	return found;
}

/** Where everything of `row` but ⋯ and the time stands, from its corner. */
function places(row: Element): string {
	const corner = row.getBoundingClientRect();
	const dots = more(row);
	const time = timeOf(row);
	return painted(row)
		.filter((box) => dots?.contains(box.owner) !== true && time?.contains(box.owner) !== true)
		.map((box) =>
			[box.of, box.left - corner.left, box.top - corner.top, box.right - box.left]
				.map((each) => (typeof each === "number" ? Math.round(each) : each))
				.join(" "),
		)
		.concat(`high ${Math.round(corner.height)}`)
		.join(" | ");
}

/** The parts of a row that are no link or button of their own. */
const KINDS = [
	"[data-coding-session-time]",
	"[data-snoozed-until]",
	"[data-on-machine]",
	"[data-session-status]",
	"[data-snooze-back]",
	"[data-rest] > span:not([data-snooze-back])",
];
const PARTS = KINDS.join(", ");
const kindOf = (part: Element) => KINDS.find((kind) => part.matches(kind))!;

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
			// What is a link of its own stays on top, and ⋯ too.
			for (const own of row.querySelectorAll("[data-pull-badge], [data-coding-more]")) {
				const box = seen(own, own.getBoundingClientRect(), "", own);
				if (box === undefined) continue;
				const top = document.elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2);
				if (top === null || !own.contains(top)) wrong.push(`covered in "${nameOf(row).textContent}"`);
			}
			for (const part of row.querySelectorAll(PARTS)) {
				// On a desktop ⋯ takes the time's and the date's place under the pointer: a press there is its own.
				if (innerWidth > 1000 && part.matches("[data-coding-session-time], [data-snoozed-until]")) continue;
				to = undefined;
				if (!(await press(part))) continue;
				kinds.add(kindOf(part));
				if (to !== href) wrong.push(`${part.textContent || "a sign"} of "${nameOf(row).textContent}" → ${to}`);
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
			// One failed with a reason said, the other with none: both have the line.
			if (state.includes("failed"))
				await facts(made, {
					attention: "failed",
					...(state.includes("unsaid") ? {} : { reason: "the_model_gave_no_answer" }),
				});
		};
		await row("Fix the cart totals", upstairs.machine, "pull flag back");
		await row("Fix the checkout", away.machine, "pull flag back");
		await row("Fix the basket", mini.machine, "pull flag");
		await row("Fix the orders", mac, "pull back");
		await row("Fix the mails", upstairs.machine, "pull working");
		await row("Fix the prices", away.machine, "flag");
		await row("Fix the labels", upstairs.machine, "");
		await row("Fix the stock", upstairs.machine, level % 2 === 0 ? "failed pull" : "failed unsaid pull");
	}
	// A long name and nothing but its time.
	without.add(await session(page, page.pi, "Plan the summer holiday of the whole family", mac));
	// A short name, and room for the whole of the machine's.
	without.add(await session(page, page.pi, "Disk", upstairs.machine));
	const later = await session(page, page.pi, "Renew the domain of the shop", upstairs.machine);
	const terms = { kind: "until", at: Date.now(), until: Date.now() + 2 * 86_400_000, answered: 0 };
	await setMark(page.person, later, "edgardo.machines.snooze", JSON.stringify(terms));
	await setMark(page.person, later, "edgardo.machines.snoozed", true);
	for (const [name, days] of [
		["Order the seeds for the whole of next season", 30],
		["Wait for the review of the shop", 0],
	] as const) {
		const away = await session(page, page.pi, name, mac);
		const until = days === 0 ? 0 : Date.now() + days * 86_400_000;
		const kept = { kind: "until", at: Date.now(), until, answered: 0 };
		await setMark(page.person, away, "edgardo.machines.snooze", JSON.stringify(kept));
		await setMark(page.person, away, "edgardo.machines.snoozed", true);
	}
	await page.setViewport(DESKTOP);
	page.render(<Page />);
	await waitFor(
		() => {
			assert.equal(document.querySelectorAll("[data-session-status]").length, 20);
			assert.equal(document.querySelectorAll("[data-snooze-back]").length, 15);
			assert.equal(document.querySelectorAll('[data-session-detail="working"]').length, 5);
			assert.equal(document.querySelectorAll('[data-session-detail="failed"]').length, 5);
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
	it(`keeps the rule of a row's two lines, in ${language}`, async () => {
		const page = await world(language);
		const found: Record<string, string[]> = {};
		for (const size of ["1440", "390", "320"] as const) {
			await at(page, size);
			for (const grid of [false, true]) {
				const style = document.head.appendChild(document.createElement("style"));
				style.textContent = grid ? LOOKS_GRID : "";
				await fitted();
				const wrong = [...broken(), ...halved(), ...collisions()];
				if (wrong.length > 0) found[`${size}${grid ? " with Quiet look" : ""}`] = wrong.slice(0, 40);
				style.remove();
			}
		}
		// Pointed at: ⋯ takes the time's place, and nothing else moves, shrinks or appears.
		await at(page, "1440");
		for (const row of rows().filter((each) => each.matches("[data-machine-session]"))) {
			row.scrollIntoView({ block: "center" });
			await page.user.hover(document.body);
			const before = places(row);
			await page.user.hover(row.querySelector("a[data-coding-row]")!);
			const after = places(row);
			const name = nameOf(row).textContent;
			if (after !== before) found[`moved under the pointer: ${name}`] = [before, after];
			const wrong = [...(timeOf(row) !== null && shown(timeOf(row)) ? ["the time beside ⋯"] : []), ...broken(row)];
			if (wrong.length > 0) found[`pointed at ${name}`] = wrong.slice(0, 5);
			if (Object.keys(found).length > 6) break;
		}
		assert.deepEqual(found, {});
		// The machine is named in full to a pointer and to a screen reader, however little of it is seen.
		const machine = document.querySelector(`[data-on-machine="${UPSTAIRS}"]`)!;
		assert.deepEqual([machine.textContent, machine.getAttribute("title")], [UPSTAIRS, UPSTAIRS]);
		await page.loaded();
	});
}

for (const size of ["1440", "390", "320"] as const) {
	it(`opens the session by a press on any part of its row, ${size} px wide`, async () => {
		const page = await world("en");
		await at(page, size);
		const snoozed = () => document.querySelector("[data-snoozed-count]")?.getAttribute("data-snoozed-count");
		const before = snoozed();
		const { kinds, wrong } = await presses(page);
		assert.deepEqual(wrong.slice(0, 12), []);
		// On a desktop ⋯ has the time's and the date's place while the row is pointed at.
		const there = KINDS.filter(
			(kind) => size !== "1440" || !["[data-coding-session-time]", "[data-snoozed-until]"].includes(kind),
		);
		assert.deepEqual([...kinds].sort(), there.sort(), "every kind of part was pressed");
		await page.loaded();
		assert.equal(snoozed(), before, "no press brought a session back");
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
		].filter((each) => each.getClientRects().length > 0);
		assert.equal(words.length, 3);
		const low = words.map((each) => [each.textContent, contrast(each)] as const).filter(([, at]) => at < 4.5);
		assert.deepEqual(low, [], scheme);
	}
	await page.loaded();
});
