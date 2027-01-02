// Which machine each session row names: this device too, on the first line of a row of one line and on the second of one
// of two, in rows another plugin draws as well, and not under a machine's own heading. Names that begin alike stay apart,
// and in a line too narrow for all the parts give way in their order.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import {
	defineFacet,
	epochNow,
	type PiRoamPrincipal,
	type PluginFacet,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections, type RailModel, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { waitFor } from "@testing-library/dom";
import { look } from "./look.ts";
import { pulls, without } from "./pulls.tsx";
import { ask, facts, folder, prefer, setMark } from "./world.node.ts";
import { CODING, otherMachine, project, SIDEBAR, session, thisDevice } from "./world.ts";

function Page() {
	return <PageView current page={usePageView()} />;
}

/** The session a stand-in for a captain's crew draws. */
const crew: { session?: SessionId } = {};

/** A row as the captains plugin draws one of a crew: the app's own row, its end with another plugin's sign and time. */
function Crew({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const workspace = crew.session;
	if (workspace === undefined) return null;
	const row = {
		kind: "workspace" as const,
		workspace: workspace as never,
		workspaceKind: SessionWorkspace.name,
		name: "Crew member",
		path: [root, workspace as never],
		presence: {
			kind: "present" as const,
			touchedAt: epochNow(),
			attention: "none" as const,
			summary: null,
			marks: {},
		},
		access: undefined,
	};
	return (
		<div data-crew="">
			<RailRowView
				model={{ ...model, look: (each) => ({ ...model.look(each), line: () => <span>2m</span> }) }}
				row={row}
			/>
		</div>
	);
}

const captains: PluginFacet<PiRoamPrincipal> = {
	name: "edgardo.stand-in-crew",
	facet: defineFacet((_host, self) =>
		self.contribute(CodingRailSections, [
			{ slot: "body", part: "edgardo.stand-in-crew.rows", order: 10, component: Crew },
		]),
	),
};

const SIZES = { "1440": DESKTOP, "390": { ...PHONE, width: 390 } } as const;
const drawer = () => document.querySelector<HTMLElement>("[data-coding-drawer-kept]");
const here = () => (window.innerWidth < 768 ? drawer()! : document.body);
const rowOf = (id: string) => here().querySelector<HTMLElement>(`[data-machine-session="${id}"]`)!;
const named = (row: Element | null) =>
	[...(row?.querySelectorAll<HTMLElement>("[data-on-machine]") ?? [])].filter(
		(word) => word.checkVisibility() && word.getBoundingClientRect().width > 0,
	);
const nameIn = (word: Element) => word.querySelector<HTMLElement>("span > span")!;

/** The parts of the words of `row`'s machines that show in part alone, above or below: letters cut across. */
const slivers = (row: Element) =>
	named(row).flatMap((word) => {
		const box = word.getBoundingClientRect();
		return [...word.querySelectorAll("span")].filter((part) => {
			const own = part.getBoundingClientRect();
			return own.width > 0 && own.top > box.top + 1 && own.top < box.bottom - 1;
		});
	});

/** Whether all of `part` is painted: in its box, and in that of everything around it that cuts. */
function whole(part: Element): boolean {
	const box = part.getBoundingClientRect();
	if (box.width === 0 || part.scrollWidth > part.clientWidth + 1) return false;
	// What the line has no room for is there to be read, out of sight (fit.ts).
	if (!part.checkVisibility({ opacityProperty: true })) return false;
	for (let each = part.parentElement; each !== null; each = each.parentElement) {
		const style = getComputedStyle(each);
		if (style.overflowX === "visible") continue;
		const clip = each.getBoundingClientRect();
		if (box.left < clip.left - 1 || box.right > clip.right + 1) return false;
		// What the list scrolls away is still there.
		if (style.overflowY !== "auto" && style.overflowY !== "scroll" && box.top > clip.bottom - 2) return false;
	}
	return true;
}

async function at(page: ComponentPage, size: keyof typeof SIZES) {
	await page.setViewport(SIZES[size]);
	if (size === "390") {
		await waitFor(() => assert.ok(drawer()?.querySelector("[data-machine-session]") != null));
		await page.loaded();
		for (let each: Element | null = drawer(); each !== null; each = each.parentElement)
			each.removeAttribute("hidden");
		drawer()!.style.cssText = "transform: none; translate: none; opacity: 1; visibility: visible";
	}
	await page.loaded();
}

/** Sessions on this device and on two machines named alike. */
async function world(language = "en") {
	const page = await componentPage({
		as: "owner",
		address: CODING,
		builtIns: SIDEBAR,
		facets: [look, pulls, captains],
		language,
		...(language === "en" ? {} : { expectErrors: "the app's own words have no Spanish without its translations" }),
	});
	without.clear();
	const mac = await thisDevice(page);
	const one = await otherMachine(page, "Vps One", { sessions: [], projects: [] });
	const two = await otherMachine(page, "Vps Two", { sessions: [], projects: [] });
	const made = async (name: string, machine: typeof mac, state = "", inside = page.pi) => {
		const id = await session(page, inside, name, machine);
		if (!state.includes("pull")) without.add(id);
		if (state.includes("flag")) await ask(id, "Merge now?");
		if (state.includes("working")) await facts(id, { attention: "working" });
		if (state.includes("back")) {
			const back = JSON.stringify({ kind: "back", why: "time" });
			await setMark(page.person, id, "edgardo.machines.snooze", back);
			await setMark(page.person, id, "edgardo.machines.snoozed", true);
		}
		return id;
	};
	const outer = await project(page, "Outer", mac, await folder(`outer-${language}`));
	const inner = await project(page, "Inner", mac, await folder(`inner-${language}`), outer);
	const ids = {
		deep: await made("Draw the winter beds and the spring ones", two.machine, "", inner),
		short: await made("Plan the summer holiday of the whole family", mac),
		two: await made("Fix the cart", mac, "working"),
		first: await made("Fix the checkout of the shop", one.machine, "flag pull back"),
		second: await made("Fix the basket of the shop", two.machine, "flag pull back"),
		working: await made("Fix the orders", one.machine, "working pull back"),
		later: await made("Renew the domain of the shop", two.machine),
		crew: await made("Crew member", one.machine),
		pinned: await made("Pinned one", mac),
	};
	const terms = { kind: "until", at: Date.now(), until: Date.now() + 2 * 86_400_000, answered: 0 };
	await setMark(page.person, ids.later, "edgardo.machines.snooze", JSON.stringify(terms));
	await setMark(page.person, ids.later, "edgardo.machines.snoozed", true);
	await setMark(page.person, ids.pinned, "pi.coding.pinned", true);
	crew.session = ids.crew;
	// Not the phone's size a case before may have left: there each row stands twice.
	await page.setViewport(DESKTOP);
	page.render(<Page />);
	await waitFor(
		() => {
			assert.equal(document.querySelectorAll("[data-session-status]").length, 2);
			assert.equal(document.querySelectorAll("[data-snooze-back]").length, 3);
			assert.ok(document.querySelector("[data-snoozed-count]") !== null);
		},
		{ timeout: 30_000 },
	);
	await page.loaded();
	return { page, ids };
}

async function openSnoozed(page: ComponentPage) {
	await page.user.click(page.screen.getByRole("button", { name: /^(Snoozed|Pospuestas)/ }));
	await waitFor(() => assert.ok(document.querySelector("[data-snoozed-until]") !== null));
	await page.loaded();
}

it("names this device in a row of one line, of two, of a crew, pinned and snoozed, without a row growing", async () => {
	const { page, ids } = await world();
	await openSnoozed(page);
	await waitFor(() => assert.equal(named(rowOf(ids.short)).length, 1));
	const inCrew = () => document.querySelector("[data-crew]");
	const pinned = () => document.querySelector("[data-coding-pinned] [data-session-row]");
	for (const [row, machine] of [
		[() => rowOf(ids.short), "This device"],
		[() => rowOf(ids.two), "This device"],
		[inCrew, "Vps One"],
		[pinned, "This device"],
		[() => rowOf(ids.later), "Vps Two"],
	] as const)
		await waitFor(() => assert.equal(named(row())[0]?.textContent, machine));
	// Where: at the end of the one line before the time, else on the second line.
	const line = rowOf(ids.short).querySelector("[data-coding-session-time]")!.getBoundingClientRect();
	const word = named(rowOf(ids.short))[0]!.getBoundingClientRect();
	assert.ok(word.right <= line.left && Math.abs(word.top - line.top) < 6);
	assert.ok(named(rowOf(ids.two))[0]!.closest("[data-session-detail]") !== null);
	assert.equal(named(rowOf(ids.two)).length, 1);
	// A computer before it, and a return date whole beside it.
	assert.ok(named(rowOf(ids.short))[0]!.querySelector(":scope > svg") !== null);
	assert.ok(whole(rowOf(ids.later).querySelector("[data-snoozed-until]")!));
	// The heights of a row of one line and of two, as without the words.
	assert.equal(rowOf(ids.short).getBoundingClientRect().height, 30);
	assert.equal(rowOf(ids.two).getBoundingClientRect().height, 46);
	assert.equal(rowOf(ids.later).getBoundingClientRect().height, 30);
	await page.loaded();
});

for (const language of ["en", "es"]) {
	it(`keeps machines whose names begin alike apart in the fullest rows, in ${language}`, async () => {
		const { page, ids } = await world(language);
		const grid = document.head.appendChild(document.createElement("style"));
		for (const size of ["1440", "390"] as const) {
			await at(page, size);
			// Also under the sizes Quiet look gives.
			for (const sizes of [
				"",
				":root:root:root { --c-row: 30px; --c-row-two: 46px; --c-tile: 19px; --c-gap: 8px; }",
			]) {
				grid.textContent = sizes;
				for (const [id, machine] of [
					[ids.first, "Vps One"],
					[ids.second, "Vps Two"],
					[ids.short, "This device"],
				] as const) {
					const [word] = named(rowOf(id));
					assert.equal(word?.dataset.onMachine, machine);
					assert.ok(whole(nameIn(word!)), `${size} px ${sizes}: ${machine} is cut`);
				}
				assert.equal(named(rowOf(ids.working)).length, 1);
				// Also a row of one line two projects deep, where the name has less than it would like.
				assert.ok(whole(nameIn(named(rowOf(ids.deep))[0]!)), `${size} px ${sizes}: the deep row's machine is cut`);
				for (const id of Object.values(ids))
					if (rowOf(id) !== null) assert.equal(slivers(rowOf(id)).length, 0, `${size} px: letters cut across`);
				// The session's name keeps about 6rem beside the machine and the time, where the row can give it.
				const name = rowOf(ids.short).querySelector("[data-coding-row-name]")!.getBoundingClientRect();
				assert.ok(name.width >= 95, `${size} px: ${name.width} px of the name`);
			}
		}
		grid.remove();
		await page.loaded();
	});
}

/** What a second line may say, by the row: that it needs the person, or what it does. */
const FULLEST = { "that needs you": "first", "at work": "working" } as const;

for (const language of ["en", "es"])
	for (const [says, which] of Object.entries(FULLEST)) {
		it(`gives way on the narrowing second line of a session ${says} in its order, in ${language}`, async () => {
			const { page, ids } = await world(language);
			await at(page, "1440");
			const doingOf = "[data-rest] > span:not([data-snooze-back])";
			if (which === "working") await waitFor(() => assert.ok(rowOf(ids[which]).querySelector(doingOf) !== null));
			await page.loaded();
			const line = rowOf(ids[which]).querySelector<HTMLElement>("[data-session-detail]")!;
			const part = (selector: string) => line.querySelector(selector)!;
			const flag = line.querySelector("[data-session-status] > span");
			const back = part("[data-snooze-back]");
			const badge = part("[data-pull-badge]");
			const [number, count] = [...badge.querySelectorAll(":scope > span:not([data-checks])")];
			const doing = line.querySelector(doingOf);
			const machine = part("[data-on-machine]");
			const seen = (each: Element) => each.getBoundingClientRect().width > 2 && whole(each);
			const parts: Record<string, () => boolean> = {
				word: () => seen(back.querySelector("span")!),
				count: () => seen(count!),
				number: () => seen(number!),
				...(doing === null ? {} : { doing: () => doing.scrollWidth <= doing.clientWidth + 1 }),
				sign: () => seen(back.querySelector("svg")!),
				machine: () => seen(nameIn(machine)),
			};
			/** The widest line at which each part has given way. */
			const gone: Record<string, number> = {};
			// The sidebar narrows, as a person narrows it, and the line with it.
			const rail = line.closest<HTMLElement>("[data-coding-rail]")!;
			const beside = rail.getBoundingClientRect().width - line.getBoundingClientRect().width;
			for (let width = Math.floor(line.getBoundingClientRect().width); width >= 170; width--) {
				rail.style.inlineSize = `${width + beside}px`;
				// The line is fitted after it has been laid out.
				await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
				for (const [name, there] of Object.entries(parts))
					if (gone[name] === undefined && !there()) gone[name] = width;
				if (flag !== null) assert.ok(whole(flag), `${width} px: Needs you is cut`);
				assert.ok(seen(machine.querySelector("svg")!), `${width} px: the machine's sign is gone`);
			}
			// What still stands at the narrowest counts as going below it.
			const order = Object.keys(parts).map((name) => gone[name] ?? 0);
			assert.deepEqual(
				order,
				[...order].sort((a, b) => b - a),
				JSON.stringify(gone),
			);
			assert.ok(order[0]! > 0, JSON.stringify(gone));
			rail.style.inlineSize = "";
			await page.loaded();
		});
	}

it("names no machine under its own heading, and still in what stands under none", async () => {
	const { page, ids } = await world();
	await prefer(page.person, "edgardo.machines.by-machine", true);
	await waitFor(() => assert.ok(document.querySelector("[data-machine] [data-machine-session]") !== null));
	await page.loaded();
	assert.equal(named(document.querySelector('[data-machine="Vps One"]')).length, 0);
	assert.equal(named(document.querySelector('[data-machine="This device"]')).length, 0);
	await waitFor(() => assert.equal(named(document.querySelector("[data-crew]"))[0]?.textContent, "Vps One"));
	await waitFor(() =>
		assert.equal(named(document.querySelector("[data-coding-pinned]"))[0]?.textContent, "This device"),
	);
	await openSnoozed(page);
	await waitFor(() => assert.equal(named(rowOf(ids.later))[0]?.textContent, "Vps Two"));
	await page.loaded();
});

it("shows of a machine's name all, or nothing under its sign, at 320 px", async () => {
	const { page, ids } = await world();
	await page.setViewport({ ...PHONE, width: 320 });
	await waitFor(() => assert.ok(drawer()?.querySelector("[data-machine-session]") != null));
	await page.loaded();
	for (let each: Element | null = drawer(); each !== null; each = each.parentElement) each.removeAttribute("hidden");
	drawer()!.style.cssText = "transform: none; translate: none; opacity: 1; visibility: visible";
	await page.loaded();
	for (const id of Object.values(ids)) {
		const row = rowOf(id);
		if (row === null || !row.checkVisibility()) continue;
		assert.equal(named(row).length, 1, row.textContent ?? "");
		assert.equal(slivers(row).length, 0, `letters cut across: ${row.textContent}`);
	}
	await page.loaded();
});
