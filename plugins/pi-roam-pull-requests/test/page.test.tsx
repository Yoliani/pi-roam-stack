// The tab and the reader behind the badges, in a page of a real browser: the plugin's own server answers, its `gh` a
// stand-in, so what GitHub has is the case's and no account is read.
// roam-test: server test/fake-gh.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import type { SessionId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { ViewRoute } from "@earendil-works/pi-roam/v1/web";
import { Composer, ComposerFooterView } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { Badge } from "../badge.tsx";
import { Chip } from "../chip.tsx";
import { type Place, type PullRef, Pulls } from "../contract.ts";
import { readAnew, useSessionPulls } from "../feed.tsx";
import { ComposerReach } from "../hand.tsx";
import { Pane } from "../pane.tsx";
import { github, sessionWith, unlink } from "./pulls.node.ts";

const main = "1" as ConversationKey;
const ref: PullRef = { host: "github.com", owner: "acme", repo: "shop", number: 12 };
const CART = { number: 12, title: "Faster cart" };

/** The owner's page: only they read pull requests. The plugin's own `PullsFeed` is on it, as on every page. */
const open = () =>
	componentPage({ as: "owner", builtIns: ["mentions", "preferences", "sessions", "things", "transcript"] });

const here = (value: PullRef | undefined) =>
	({ value, replace: () => undefined }) as unknown as ViewRoute<PullRef | undefined>;

/** The page is looked at again: it reads anew what it shows. */
const look = () => document.dispatchEvent(new Event("visibilitychange"));

/** What the page asked of its sessions' pull requests, in order. */
const reads = (page: ComponentPage) =>
	page.calls.log
		.filter(({ contract, method }) => contract === Pulls.name && method === "of")
		.map(({ args }) => args[0] as { readonly places: readonly Place[]; readonly fresh: boolean })
		.map(({ places, fresh }) => `${fresh ? "fresh" : "kept"}${places[0]?.worked === true ? " worked" : ""}`);

it("keeps a later read's answer when an earlier one comes in after it", async () => {
	const Shown = ({ session }: { readonly session: SessionId }) => {
		const answer = useSessionPulls(session);
		return <p data-shown="">{answer === undefined ? "unread" : `${answer.pulls.length} pulls`}</p>;
	};
	const page = await open();
	await github([CART]);
	const session = await sessionWith(page.team, { linked: [12] });
	const shown = () => document.querySelector("[data-shown]")?.textContent;
	const slow = page.calls.holdAnswer(Pulls, "of");
	page.render(<Shown session={session} />);
	const early = (await slow.answered) as readonly { readonly pulls: readonly unknown[] }[];
	assert.deepEqual(
		early.map(({ pulls }) => pulls.length),
		[1],
		"the early answer still has it",
	);
	// Unlinked meanwhile: read anew there is none.
	await unlink(session, 12);
	await readAnew(session);
	await waitFor(() => assert.equal(shown(), "0 pulls"));
	slow.release();
	await page.loaded();
	assert.equal(shown(), "0 pulls");
});

it("reads the files again once a new commit is there", async () => {
	const page = await open();
	await github([{ ...CART, sha: "a", file: "src/a.ts" }]);
	const session = await sessionWith(page.team, { linked: [12] });
	page.render(<Pane conversation={main} route={here(ref)} session={session} />);
	await page.user.click(await page.screen.findByRole("button", { name: "Files 1" }));
	await waitFor(() => assert.ok(document.querySelector('[data-pull-file="src/a.ts"]') !== null));
	await github([{ ...CART, sha: "b", file: "src/b.ts" }]);
	look();
	await waitFor(() => assert.ok(document.querySelector('[data-pull-file="src/b.ts"]') !== null));
	await page.loaded();
});

/** `count` files of 40 changed lines each, every line naming its file: far more than a screen holds. */
const manyFiles = (count: number) =>
	Object.fromEntries(
		Array.from({ length: count }, (_, file) => [
			`src/${file}.ts`,
			[
				"@@ -1,20 +1,20 @@",
				...Array.from({ length: 40 }, (_, at) => `${at % 2 ? "+" : "-"}const line${at} = ${file};`),
			].join("\n"),
		]),
	);
/** The tab's files in a frame as high as a screen. */
async function openFiles(patches: Readonly<Record<string, string>>) {
	const page = await open();
	await github([{ ...CART, patches }]);
	const session = await sessionWith(page.team, { linked: [12] });
	page.render(
		<div style={{ display: "flex", blockSize: 600 }}>
			<Pane conversation={main} route={here(ref)} session={session} />
		</div>,
	);
	await page.user.click(await page.screen.findByRole("button", { name: `Files ${Object.keys(patches).length}` }));
	await waitFor(() => assert.ok(document.querySelector("[data-pull-diff]") !== null));
	await page.loaded();
	return page;
}
const diffOf = (file: number) =>
	document.querySelector<HTMLElement>(`[data-pull-file="src/${file}.ts"] [data-pull-diff]`)!;
const shownAs = (file: number) => diffOf(file).dataset.pullDiff;
const scrolls = () => document.querySelector<HTMLElement>("[data-pull-body]")!;

it("draws only the files near the screen, the others as text of the same height that finds and copies the same", async () => {
	await openFiles(manyFiles(30));
	assert.deepEqual([shownAs(0), shownAs(29)], ["drawn", "plain"]);
	assert.ok(document.querySelectorAll('[data-pull-diff="drawn"]').length < 6);
	const { height } = diffOf(29).getBoundingClientRect();
	/** Where a word is in the last file: what finds it scrolls there. */
	const place = () => {
		getSelection()!.removeAllRanges();
		assert.ok((window as unknown as { find(text: string): boolean }).find("line21 = 29"));
		const at = getSelection()!.getRangeAt(0).getBoundingClientRect();
		getSelection()!.removeAllRanges();
		const file = diffOf(29).getBoundingClientRect();
		return [at.left - file.left, at.top - file.top].map(Math.round);
	};
	const found = place();
	const whole = scrolls().scrollHeight;
	const copied = () => {
		getSelection()!.selectAllChildren(scrolls());
		const text = getSelection()!.toString();
		getSelection()!.removeAllRanges();
		return text;
	};
	const before = copied();
	assert.ok(before.includes("const line39 = 0;\n") && before.includes("const line20 = 17;\nconst line21 = 17;\n"));
	scrolls().scrollTop = whole;
	await waitFor(() => assert.deepEqual([shownAs(0), shownAs(29)], ["plain", "drawn"]));
	assert.equal(diffOf(29).getBoundingClientRect().height, height);
	assert.equal(scrolls().scrollHeight, whole);
	assert.deepEqual(place(), found);
	assert.equal(copied(), before);
});

it("marks a line's changed words, by more than their colour, and copies the line as it is", async () => {
	const page = await openFiles({
		"src/cart.ts": "@@ -1,2 +1,2 @@\n const id = 1;\n-const total = sum(items);\n+const total = round(items);",
	});
	const words = () => [...document.querySelectorAll<HTMLElement>("mark")];
	assert.deepEqual(
		words().map((word) => word.textContent),
		["sum", "round"],
	);
	// Its colours came, and the marks stayed.
	await waitFor(() => assert.ok(words()[1]!.querySelector("[style]") !== null));
	assert.equal(getComputedStyle(words()[1]!).textDecorationLine, "underline");
	const added = words()[1]!.closest("[data-change]")!;
	getSelection()!.selectAllChildren(added);
	assert.equal(getSelection()!.toString(), "const total = round(items);");
	await page.loaded();
});

it("leaves a file as it is while an end of the selection is in it", async () => {
	await openFiles(manyFiles(30));
	getSelection()!.setBaseAndExtent(diffOf(0).querySelector("[data-change]")!, 0, diffOf(2), 0);
	const selected = getSelection()!.toString();
	scrolls().scrollTop = scrolls().scrollHeight;
	await waitFor(() => assert.equal(shownAs(29), "drawn"));
	assert.equal(shownAs(0), "drawn");
	assert.equal(getSelection()!.toString(), selected);
	getSelection()!.removeAllRanges();
	await waitFor(() => assert.equal(shownAs(0), "plain"));
});

it("keeps what was folded and where the files are scrolled to while it reads again", async () => {
	const patches = manyFiles(30);
	const page = await openFiles(patches);
	const fold = (file: number) => document.querySelector<HTMLElement>(`[data-pull-file="src/${file}.ts"] button`)!;
	fold(1).click();
	await waitFor(() => assert.equal(fold(1).getAttribute("aria-expanded"), "false"));
	scrolls().scrollTop = 5000;
	await waitFor(() => assert.equal(shownAs(0), "plain"));
	await github([{ ...CART, title: "Read again", patches }]);
	look();
	await page.screen.findByText("Read again");
	await page.loaded();
	assert.equal(scrolls().scrollTop, 5000);
	assert.equal(fold(1).getAttribute("aria-expanded"), "false");
	assert.equal(fold(0).getAttribute("aria-expanded"), "true");
});

it("leads to DiffsHub only while the repository is known to be public", async () => {
	const page = await open();
	await github([{ ...CART, isPrivate: true }]);
	const session = await sessionWith(page.team, { linked: [12] });
	page.render(<Pane conversation={main} route={here(ref)} session={session} />);
	const link = () => page.screen.queryByRole("link", { name: "Open in DiffsHub" });
	await page.screen.findByRole("link", { name: "GitHub" });
	assert.ok(link() === null, "private");
	await github([{ ...CART, title: "Public now", isPrivate: false }]);
	look();
	await page.screen.findByText("Public now");
	assert.equal(link()?.getAttribute("href"), "https://diffshub.com/acme/shop/pull/12");
	assert.equal(link()?.getAttribute("target"), "_blank");
	assert.equal(link()?.getAttribute("rel"), "noreferrer");
	await github([{ ...CART, title: "Not said" }]);
	look();
	await page.screen.findByText("Not said");
	assert.ok(link() === null, "not known");
	await page.loaded();
});

it("turns the watch of a pull request on and off, and offers none once it is merged", async () => {
	const page = await open();
	await github([CART]);
	const session = await sessionWith(page.team, { linked: [12] });
	page.render(<Pane conversation={main} route={here(ref)} session={session} />);
	const control = await page.screen.findByRole("switch", { name: "Watch" });
	assert.equal(control.getAttribute("aria-checked"), "false");
	await page.user.click(control);
	await waitFor(() => assert.equal(control.getAttribute("aria-checked"), "true"));
	await page.loaded();
	await page.user.click(control);
	await waitFor(() => assert.equal(control.getAttribute("aria-checked"), "false"));
	await page.loaded();
	await github([{ ...CART, state: "MERGED" }]);
	look();
	await waitFor(() => assert.ok(page.screen.queryByRole("switch") === null));
	await page.loaded();
});

it("writes the failing checks in the chat's composer, while one shows", async () => {
	const written: unknown[] = [];
	const insert = (value: unknown) => void written.push(value);
	const page = await open();
	await github([CART]);
	const session = await sessionWith(page.team, { linked: [12] });
	page.render(
		<>
			<ComposerReach
				focus={() => undefined}
				insert={insert}
				where={{ workspace: page.team, session, conversation: main }}
			/>
			<Pane conversation={main} route={here(ref)} session={session} />
			<Pane conversation={"2" as ConversationKey} route={here(ref)} session={session} />
		</>,
	);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-pull-check]").length, 2));
	await page.loaded();
	// The other conversation has no composer on screen.
	const [button, ...others] = page.screen.getAllByRole("button", { name: "Ask the agent" });
	assert.equal(others.length, 0);
	await page.user.click(button as HTMLElement);
	assert.deepEqual(written, [
		"Checks fail on https://github.com/acme/shop/pull/12: CI / test. Read their logs, find the cause and fix it.",
	]);
});

it("shows the number and status under the message box, and the others on a press, each a link to its tab", async () => {
	const page = await open();
	await github([
		{ ...CART, passing: true },
		{ number: 9, title: "Coupons" },
	]);
	const session = await sessionWith(page.team, { linked: [12], kept: [9] });
	page.render(
		<Chip
			focus={() => undefined}
			insert={() => undefined}
			where={{ workspace: page.team, session, conversation: main }}
		/>,
	);
	const link = await page.screen.findByRole("link", { name: "Pull request #12: Faster cart · Waiting for review" });
	assert.equal(link.textContent, "#12Waiting for review");
	assert.match(link.getAttribute("href") ?? "", /\/~side\/edgardo\.pulls\.pane\/github\.com\/acme\/shop\/12\?/);
	await page.loaded();
	const more = page.screen.getByRole("button", { name: "1 more pull request" });
	assert.equal(more.dataset.status, "failing");
	await page.user.click(more);
	const row = await page.screen.findByRole("link", { name: "Pull request #9: Coupons · Checks failed" });
	assert.match(row.getAttribute("href") ?? "", /\/~side\/edgardo\.pulls\.pane\/github\.com\/acme\/shop\/9\?/);
});

it("says a session's agent works there, and reads once anew when it ends, however many parts show it", async () => {
	const page = await open();
	await github([CART]);
	const session = await sessionWith(page.team, { linked: [12] });
	const show = (working: boolean) =>
		page.render(
			<>
				<Badge session={session} working={working} />
				<Badge session={session} working={working} />
			</>,
		);
	show(false);
	await waitFor(() => assert.equal(document.querySelectorAll("[data-pull-badge]").length, 2));
	await page.loaded();
	assert.ok(reads(page).every((read) => read === "kept"));
	show(true);
	await waitFor(() => {
		look();
		assert.equal(reads(page).at(-1), "kept worked");
	});
	show(false);
	await waitFor(() => assert.ok(reads(page).some((read) => read.startsWith("fresh"))));
	await page.loaded();
	assert.deepEqual(
		reads(page).filter((read) => read.startsWith("fresh")),
		["fresh worked"],
	);
});

const PHONES = [360, 402, 430] as const;
const phone = (width: number) => ({ width, height: 874, phone: true });
const DESKTOP = { width: 1280, height: 900, phone: false };

/**
 * Pi's own message box with its own row below the field, this plugin's part in it as in a session. The model picker, the
 * place's icon and the figures are stand-ins of their usual widths, marked as Pi's are: the real ones need a worker.
 */
function Box({ workspace, session, model }: { workspace: WorkspaceId; session: SessionId; model: string }) {
	const [footer] = useState(() => (
		<ComposerFooterView
			BuiltIn={() => null}
			figures={
				<div data-composer-figures="" style={{ flex: "none", inlineSize: 119, font: "12px/24px sans-serif" }}>
					$0.11
				</div>
			}
			location={<span data-place="" style={{ flex: "none", alignSelf: "center", inlineSize: 24, blockSize: 24 }} />}
			pickers={
				<button data-providers-picker="pick" style={NAME} type="button">
					{model}
				</button>
			}
		/>
	));
	const where = { workspace, session, conversation: "1" as ConversationKey };
	return <Composer draft="test" footer={footer} send={async () => undefined} where={where} />;
}
const NAME = {
	flex: "0 1 auto",
	minInlineSize: 0,
	paddingInline: 8,
	border: 0,
	font: "14px/22px sans-serif",
	overflow: "hidden",
	textOverflow: "ellipsis",
	whiteSpace: "nowrap",
} as const;
const SHORT = "Opus 5.6 (Claude Code) Max";
const LONG = "Gemini 3.5 Flash Experimental Preview 12-2026 (Antigravity) High";

const rect = (selector: string) => {
	const element = document.querySelector<HTMLElement>(`[data-composer-footer] ${selector}`);
	assert.ok(element !== null, `no ${selector}`);
	return element.getBoundingClientRect();
};
/** Which of `selectors` stand on one line, line by line. */
const lines = (selectors: readonly string[]): string[][] => {
	const found: { middle: number; on: string[] }[] = [];
	for (const selector of selectors) {
		const { top, bottom } = rect(selector);
		const middle = (top + bottom) / 2;
		const line = found.find((each) => Math.abs(each.middle - middle) <= 3);
		if (line === undefined) found.push({ middle, on: [selector] });
		else line.on.push(selector);
	}
	return found.sort((a, b) => a.middle - b.middle).map(({ on }) => on);
};
const NAMED = "[data-providers-picker]";
const PLACE = "[data-place]";
const FIGURES = "[data-composer-figures]";
/** Nothing stands out of the message box, but for the room Pi gives a control's fill. */
const inside = () => {
	const box = document.querySelector("[data-composer-field]")!.getBoundingClientRect();
	for (const selector of [NAMED, PLACE, FIGURES]) {
		const { left, right } = rect(selector);
		assert.ok(left >= box.left - 7 && right <= box.right + 7, `${selector}: ${left} to ${right}`);
	}
	assert.ok(document.documentElement.scrollWidth <= innerWidth);
	return box;
};

/** `column`: how wide the chat is where a sidebar or a tab stands beside it; left out, as wide as the window. */
async function boxAt(width: number, model: string, numbers: readonly number[], column?: number) {
	const page = await componentPage({
		as: "owner",
		builtIns: ["mentions", "preferences", "sessions", "things", "transcript"],
		viewport: width === DESKTOP.width ? DESKTOP : phone(width),
	});
	await github(numbers.map((number) => ({ number, title: `Keep cart ${number} while its order is paid` })));
	const session = await sessionWith(page.team, { linked: numbers });
	page.render(
		<div style={{ inlineSize: column }}>
			<Box model={model} session={session} workspace={page.team} />
		</div>,
	);
	await waitFor(() => rect(CHIP));
	if (numbers.length > 1) await waitFor(() => assert.equal(rect(MORE).height > 0, true));
	await page.loaded();
	return page;
}
const CHIP = "[data-pull-chip]";
const MORE = "[data-pull-more]";
/** Few, many, and numbers as long as they get. */
const PULLS = {
	one: [19],
	several: [11, 12, 13, 14, 15, 16, 17, 18, 19],
	long: Array.from({ length: 13 }, (_, index) => 12_340 + index),
};

for (const width of PHONES)
	for (const [name, numbers] of Object.entries(PULLS))
		it(`keeps the row under the message box to two tidy lines at ${width} px, with ${name}`, async () => {
			await boxAt(width, LONG, numbers);
			const pulls = numbers.length > 1 ? [CHIP, MORE] : [CHIP];
			assert.deepEqual(lines([...pulls, NAMED, PLACE, FIGURES]), [
				[...pulls, NAMED],
				[PLACE, FIGURES],
			]);
			const model = document.querySelector<HTMLElement>(NAMED)!;
			assert.ok(model.scrollWidth > model.clientWidth, "the model's name gives way");
			const box = inside();
			// It gives way no more than it must: what is kept free for the numbers is nearly what they take.
			assert.ok(box.right - rect(NAMED).right <= 8, `${box.right - rect(NAMED).right} px left over`);
			assert.ok(rect(PLACE).left - box.left <= 8);
			assert.ok(box.right - rect(FIGURES).right <= 8);
		});

it("keeps several in no box of their own on a phone, and in one on a desktop", async () => {
	const page = await boxAt(402, SHORT, PULLS.several);
	const edge = () => getComputedStyle(document.querySelector(CHIP)!.parentElement!).borderTopWidth;
	assert.equal(edge(), "0px");
	await page.setViewport(DESKTOP);
	await waitFor(() => assert.equal(edge(), "1px"));
	assert.equal(lines([NAMED, FIGURES]).length, 1);
	assert.ok(rect(FIGURES).left - rect(PLACE).right < 12, "as it was");
});

for (const [name, numbers] of Object.entries(PULLS))
	it(`keeps the row to two tidy lines in a chat as narrow as a phone beside a sidebar, with ${name}`, async () => {
		await boxAt(768, LONG, numbers, 446);
		const pulls = numbers.length > 1 ? [CHIP, MORE] : [CHIP];
		assert.deepEqual(lines([...pulls, NAMED, PLACE, FIGURES]), [
			[...pulls, NAMED],
			[PLACE, FIGURES],
		]);
		inside();
	});

for (const width of [320, 390])
	it(`lists all in rows for a finger that keep their titles, on the screen, at ${width} px`, async () => {
		// As many as a session keeps.
		const page = await boxAt(width, SHORT, PULLS.long.concat(PULLS.several));
		// What a finger hits is larger than what it sees, and stops short of the second line.
		const more = rect(MORE);
		const at = (x: number, y: number) => document.elementFromPoint(x, y)?.closest(MORE) instanceof Element;
		assert.ok(at(more.left - 4, more.top - 6) && at(more.right + 4, more.bottom + 2));
		await page.user.click(document.querySelector(MORE)!);
		const rows = await waitFor(() => {
			const found = [...document.querySelectorAll<HTMLElement>("[role=dialog] [data-pull-chip]")];
			assert.equal(found.length, 20);
			// Once it has opened: it grows as it does.
			assert.ok(found[0]!.getBoundingClientRect().height >= 44, "rows for a finger");
			return found;
		});
		const popup = document.querySelector<HTMLElement>("[role=dialog]")!;
		const { left, right, top, bottom } = popup.getBoundingClientRect();
		assert.ok(left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight, "on the screen");
		for (const row of rows) {
			const box = row.getBoundingClientRect();
			const title = [...row.children].find((part) => part.textContent?.startsWith("Keep cart"))!;
			assert.ok(box.height >= 43.9, `${box.height} px high`);
			assert.ok(title.getBoundingClientRect().width >= box.width * 0.8, "the title has its line");
		}
		rows.at(-1)!.scrollIntoView();
		assert.ok(rows.at(-1)!.getBoundingClientRect().bottom <= bottom, "the last is reached");
	});
