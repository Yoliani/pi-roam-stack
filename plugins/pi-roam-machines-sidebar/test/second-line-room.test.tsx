// A second line leaves no hole: a pull request's number shows whenever it fits whole, and where it, the count of others
// or the word of Back goes, its room goes too, at every width.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { look } from "./look.ts";
import { more, pulls, without } from "./pulls.tsx";
import { ask, facts, setMark } from "./world.node.ts";
import { CODING, otherMachine, SIDEBAR, session, thisDevice } from "./world.ts";

function Page() {
	return <PageView current page={usePageView()} />;
}

const SIZES = [
	{ ...DESKTOP, width: 1440 },
	{ ...PHONE, width: 390 },
] as const;

/** Quiet look's font, sizes and grid for a phone's rows. */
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
const rowsOf = () => (window.innerWidth < 768 ? drawer()! : document.body);

/** After the page has laid out again and what watches it has answered. */
const settled = () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));

/**
 * Until what the lines say holds still over a frame: a session's state can change its words at any time, and a line is
 * fitted to new words only as the next frame is drawn.
 */
async function steady(lines: readonly Element[]) {
	const said = () => lines.map((line) => line.textContent).join("|");
	let was: string;
	do {
		was = said();
		await settled();
	} while (was !== said());
}

/** Whether `part` is painted where it stands. */
function shown(part: Element): boolean {
	const box = part.getBoundingClientRect();
	for (
		let each: Element | null = part;
		each !== null && !each.matches("[data-session-detail]");
		each = each.parentElement
	)
		if (getComputedStyle(each).opacity === "0") return false;
	const line = part.closest("[data-session-detail]")!.getBoundingClientRect();
	return box.width > 0.5 && box.top < line.bottom - 2 && box.left < line.right - 0.5;
}

/** What is painted on `line`, left to right: each sign, dot and word by its own box, a word cut by its ellipsis too. */
function painted(line: Element) {
	const parts = line.querySelectorAll<Element>(
		"[data-session-status] > *, [data-pull-badge] > *, [data-snooze-back] > *, [data-on-machine] > svg, [data-on-machine] > span > span, [data-rest] > span:not([data-snooze-back])",
	);
	return [...parts]
		.filter(shown)
		.map((part) => {
			const box = part.getBoundingClientRect();
			// A word that has wrapped out of its own box is not there.
			const text = [...part.childNodes].find((node) => node.nodeType === Node.TEXT_NODE);
			if (text !== undefined) {
				const range = document.createRange();
				range.selectNodeContents(text);
				const word = range.getBoundingClientRect();
				if (word.top > box.bottom - 2) return { what: "", left: box.left, right: box.left };
			}
			return {
				what: part.getAttribute("data-checks") ?? (part.textContent || "a sign"),
				left: box.left,
				right: box.right,
			};
		})
		.filter((part) => part.right > part.left)
		.sort((a, b) => a.left - b.left);
}

/** The widest room between two neighbours on `line`: a part's own spacing is 6 px at most, and a pixel for rounding. */
function holes(line: Element): string[] {
	const parts = painted(line);
	return parts.slice(1).flatMap((part, index) => {
		const room = part.left - parts[index]!.right;
		return room > 7 ? [`${Math.round(room)} px between ${parts[index]!.what} and ${part.what}`] : [];
	});
}

for (const language of ["en", "es"]) {
	it(`shows a pull request's number wherever it fits and leaves no hole, in ${language}`, async () => {
		const page = await componentPage({
			as: "owner",
			address: CODING,
			builtIns: SIDEBAR,
			facets: [look, pulls],
			language,
			...(language === "en" ? {} : { expectErrors: "the app's own words have no Spanish without its translations" }),
		});
		without.clear();
		more.clear();
		const mac = await thisDevice(page);
		const { machine } = await otherMachine(page, "Vps One", { sessions: [], projects: [] });
		const made = async (name: string, on: typeof mac, state: string) => {
			const id = await session(page, page.pi, name, on);
			more.set(id, "+2");
			await ask(id, "Pay now?");
			if (state.includes("working")) await facts(id, { attention: "working" });
			if (state.includes("back")) {
				await setMark(page.person, id, "edgardo.machines.snooze", JSON.stringify({ kind: "back", why: "time" }));
				await setMark(page.person, id, "edgardo.machines.snoozed", true);
			}
			await setMark(page.person, id, "pi.coding.pinned", true);
			return id;
		};
		// The row of the report, pinned: Needs you, the pull request with its checks and two more, the machine.
		const ids = [
			await made("Reconcile the invoices", machine, ""),
			await made("Reconcile the returns", machine, "back"),
			await made("Reconcile the stock", machine, "working back"),
		];
		await page.setViewport(DESKTOP);
		page.render(<Page />);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-pull-badge]").length, ids.length), {
			timeout: 30_000,
		});
		await page.loaded();
		const style = document.head.appendChild(document.createElement("style"));
		const wrong: string[] = [];
		for (const size of SIZES) {
			await page.setViewport(size);
			if (size.width < 768) {
				await waitFor(() => assert.ok(drawer()?.querySelector("[data-session-detail]") != null));
				await page.loaded();
				for (let each: Element | null = drawer(); each !== null; each = each.parentElement)
					each.removeAttribute("hidden");
				drawer()!.style.cssText = "transform: none; translate: none; opacity: 1; visibility: visible";
			}
			for (const grid of [false, true]) {
				style.textContent = grid ? LOOKS_GRID : "";
				await page.loaded();
				await settled();
				const where = `${size.width} px${grid ? " with a look" : ""}`;
				const lines = [...rowsOf().querySelectorAll<HTMLElement>("[data-session-detail]")].filter((line) =>
					line.querySelector("[data-pull-badge]"),
				);
				assert.equal(lines.length, ids.length);
				for (const [index, line] of lines.entries()) {
					assert.equal(line.getBoundingClientRect().height, size.width < 768 ? (grid ? 16 : 16) : 16);
					for (const hole of holes(line)) wrong.push(`${where}, row ${index}: ${hole}`);
					const number = line.querySelector("[data-pull-badge] > span")!;
					const natural = () => {
						const range = document.createRange();
						range.selectNodeContents(number);
						return range.getBoundingClientRect().width;
					};
					// As it stands: room for the number and it isn't there.
					const parts = painted(line);
					const end = parts.at(-1)!.right;
					const { paddingRight } = getComputedStyle(line);
					const free = line.getBoundingClientRect().right - parseFloat(paddingRight) - end;
					const seen = parts.some((part) => part.what === number.textContent);
					if (!seen && free > natural() + 4.5)
						wrong.push(`${where}, row ${index}: no number with ${Math.round(free)} px free`);
				}
				// At every width of the sidebar down to the narrowest: no hole, and once a part is gone it stays gone.
				const rail = lines[0]!.closest<HTMLElement>("[data-coding-rail]")!;
				const last = new Map<string, boolean>();
				const words = new Map(lines.map((line) => [line, line.textContent]));
				for (let width = Math.floor(rail.getBoundingClientRect().width); width >= 180; width--) {
					rail.style.inlineSize = `${width}px`;
					await steady(lines);
					for (const [index, line] of lines.entries()) {
						for (const hole of holes(line)) wrong.push(`${where}, row ${index} at ${width}: ${hole}`);
						const now = painted(line).map((part) => part.what);
						for (const what of ["#48215", "+2"]) {
							const key = `${index} ${what}`;
							// A line whose words change, as a session's state does, starts over.
							if (words.get(line) !== line.textContent) last.delete(key);
							if (last.get(key) === false && now.includes(what))
								wrong.push(`${where}, row ${index} at ${width}: ${what} back`);
							last.set(key, now.includes(what));
						}
						words.set(line, line.textContent);
					}
				}
				rail.style.inlineSize = "";
				await settled();
			}
		}
		// At rest nothing is fitted again.
		let written = 0;
		const watch = new MutationObserver((changes) => {
			written += changes.length;
		});
		watch.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["data-off"] });
		await new Promise((done) => setTimeout(done, 1_000));
		watch.disconnect();
		assert.equal(written, 0);
		assert.deepEqual([...new Set(wrong.map((each) => each.replace(/ at \d+:/, ":")))].slice(0, 30), []);
		style.remove();
		await page.loaded();
	});
}
