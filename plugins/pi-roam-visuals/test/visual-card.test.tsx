// Each drawing in a page of a real browser: what a person reads, what a screen reader gets, and that it moves once. The
// card alone is drawn, from a call of the test's own: a session would only bring the same call to it.
import assert from "node:assert/strict";
import { it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import type { CardCall, Label, ToolCall } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { arriving } from "../arrival.ts";
import { SHOW_TOOL } from "../plugin.ts";
import { VisualCard } from "../visual-card.tsx";
import { card } from "../web.tsx";
import * as samples from "./samples.ts";

const open = () => componentPage({ builtIns: ["preferences", "things", "transcript"] });

let calls = 0;
const callOf = (args: object, at = Date.now()): ToolCall => ({
	name: SHOW_TOOL,
	toolCall: `call-${++calls}`,
	args: { kind: "object", value: args as never },
	status: "done",
	session: ids.session("s1"),
	output: "Drawn.",
	details: { at },
	images: [],
	diagnostics: [],
});

/** Draws `args` on `page`, in the place of what it showed. */
async function show(page: ComponentPage, args: object, call = callOf(args)) {
	page.render(null);
	await waitFor(() => assert.ok(page.screen.queryByRole("figure") === null));
	page.render(<VisualCard call={call} />);
	const figure = await page.screen.findByRole("figure");
	await page.loaded();
	return figure;
}

/** What a screen reader gets: the text of all that isn't hidden from it. */
function read(figure: Element): string {
	const copy = figure.cloneNode(true) as Element;
	for (const hidden of copy.querySelectorAll("[aria-hidden=true]")) hidden.remove();
	return copy.textContent ?? "";
}
/** The rows of a table, as text. */
const rows = (table: Element) =>
	[...table.querySelectorAll("tr")].map((row) => [...row.children].map((cell) => cell.textContent));

it("bars: a length from zero for each value, none for a missing one, and the data as a table", async () => {
	const page = await open();
	const figure = await show(page, samples.BARS);
	const lengths = [...figure.querySelectorAll<HTMLElement>("[data-visual-bar]")].map((bar) => [
		bar.dataset.visualBar,
		bar.style.insetInlineStart,
		bar.style.inlineSize,
	]);
	assert.deepEqual(lengths, [
		["48", "0%", "12.632%"],
		["35", "0%", "9.211%"],
		["110", "0%", "28.947%"],
		["380", "0%", "100%"],
		["0", "0%", "0%"],
	]);
	assert.match(read(figure), /Bar chart\. Lowest: Cache, Time, 0 s\. Highest: Browser tests, Time, 380 s\./);
	assert.match(read(figure), /Median of 20 runs/);
	assert.equal(figure.querySelector("p[aria-hidden]")!.textContent, "Time", "a lone series is named");
	assert.deepEqual(rows(figure.querySelector("table")!), [
		["", "Time"],
		["Install", "48 s"],
		["Lint", "35 s"],
		["Unit tests", "110 s"],
		["Browser tests", "380 s"],
		["Publish", "no data"],
		["Cache", "0 s"],
	]);
});

it("bars below zero run the other way from the same line", async () => {
	const page = await open();
	const figure = await show(page, samples.NEGATIVE);
	const [up, down] = [...figure.querySelectorAll<HTMLElement>("[data-visual-bar]")];
	assert.equal(up!.style.insetInlineStart, "62.874%");
	assert.equal(down!.style.insetInlineStart, "38.174%");
	assert.equal(down!.style.inlineSize, "24.701%");
	assert.match(read(figure), /-8\.25%/);
});

it("bars of several series name each bar", async () => {
	const page = await open();
	const figure = await show(page, samples.GROUPS);
	assert.equal(figure.querySelector("div[aria-hidden]")!.textContent!.match(/Edge and cache/g)!.length, 3);
	assert.equal(figure.querySelectorAll("[data-visual-bar]").length, 11);
});

it("a line: its names at its ends, its caveats, and the data as a table", async () => {
	const page = await open();
	const figure = await show(page, samples.LINE);
	assert.equal(figure.querySelectorAll("path[data-series]").length, 2);
	assert.match(figure.textContent!, /Web505/);
	assert.match(figure.textContent!, /The axis starts at 500 errors a day, not at zero\. 1 value is missing\./);
	assert.match(read(figure), /Line chart\. Lowest: 8 Dec, Web, 505 errors a day\. Highest: 2 Dec, Web, 1,320/);
	assert.deepEqual(rows(figure.querySelector("table")!)[4], ["4 Dec", "no data", "830 errors a day"]);
});

it("a line's values open for everyone, by keyboard too", async () => {
	const page = await open();
	const figure = await show(page, samples.ONE_LINE);
	assert.equal(figure.querySelector("p[aria-hidden]")!.textContent, "Memory, MB");
	assert.equal(figure.querySelectorAll("table").length, 1);
	assert.ok(page.screen.queryByRole("region") === null);
	const button = page.screen.getByRole("button", { name: "All values" });
	assert.equal(button.getAttribute("aria-expanded"), "false");
	button.focus();
	await page.user.keyboard("{Enter}");
	const region = await page.screen.findByRole("region", { name: "All values" });
	assert.equal(region.tabIndex, 0);
	assert.equal(figure.querySelectorAll("table").length, 1, "not twice for a screen reader");
	assert.deepEqual(rows(region)[1], ["00:00", "410 MB"]);
	assert.equal(rows(region).length, 97);
});

it("four lines with long names: named above, and a line that stops early says so", async () => {
	const page = await open();
	const figure = await show(page, samples.FOUR_LINES);
	assert.equal(figure.querySelectorAll("ul > li").length, 4);
	assert.match(figure.textContent!, /20K/);
	assert.match(figure.textContent!, /no data/);
	assert.doesNotMatch(figure.textContent!, /The axis starts/);
});

it("a flow: every step in order, where it leads, and an arrow for each jump", async () => {
	const page = await open();
	const figure = await show(page, samples.FLOW);
	const steps = [...figure.querySelectorAll("li:not([aria-hidden])")].map(read);
	assert.equal(steps.length, 8);
	assert.equal(steps[1], "2Is its signature valid?no: goes to 3. Refused with 401yes: goes to 4. Waits in the queue");
	assert.equal(steps[2], "3Refused with 401Ends here");
	assert.match(steps[6]!, /no, try again: goes back to 4\. Waits in the queue/);
	const jumps = [...figure.querySelectorAll<HTMLElement>("[data-visual-jump]")].map((jump) => jump.dataset.visualJump);
	assert.deepEqual(jumps, ["down", "down", "up"]);
});

it("a comparison: one table, its recommended option said in words", async () => {
	const page = await open();
	const figure = await show(page, samples.COMPARE);
	assert.equal(page.screen.getByRole("columnheader", { name: /Postgres/ }).textContent, "PostgresRecommended");
	assert.equal(page.screen.getAllByRole("row").length, 4);
	assert.match(read(figure), /Several machinesYesYesno data/);
});

it("every option heads its column, and four are stacked at any width", async () => {
	const page = await open();
	const four = await show(page, samples.FOUR_OPTIONS);
	assert.equal(page.screen.getAllByRole("columnheader").length, 4);
	assert.match(four.querySelector("table")!.parentElement!.className, /stacked/);
	const three = await show(page, samples.COMPARE);
	assert.doesNotMatch(three.querySelector("table")!.parentElement!.className, /stacked/);
});

it("a flow that can't be drawn: its columns are named, its notes kept", async () => {
	const page = await open();
	const figure = await show(page, samples.LOST_STEP);
	assert.deepEqual(rows(figure.querySelector("table")!), [
		["Step", "What happens", "Note", "Leads to"],
		["1", "Ask", "By mail", "yes → 7"],
		["2", "Wait", "", ""],
	]);
});

it("the step says it draws until it has drawn", () => {
	const { args } = callOf(samples.BARS);
	const said = (label: Label) => [label.verb.key, label.object];
	const call = (status: CardCall["status"], value = args): CardCall => ({
		name: SHOW_TOOL,
		args: value,
		status,
		session: ids.session("s1"),
	});
	assert.deepEqual(said(card.running!(call("pending"))), ["drawing", samples.BARS.title]);
	assert.deepEqual(said(card.running!(call("pending", { kind: "object", value: {} }))), ["drawingPlain", undefined]);
	assert.deepEqual(said(card.describe!(call("done"))), ["drew", samples.BARS.title]);
});

it("data that can't be drawn: a table that scrolls by keyboard, with the reason", async () => {
	const page = await open();
	const figure = await show(page, samples.UNUSABLE);
	assert.equal(figure.dataset.visual, "table");
	assert.deepEqual(rows(figure.querySelector("table")!)[2], ["Lint", "35 to 40"]);
	assert.equal(page.screen.getByRole("region", { name: samples.UNUSABLE.title }).tabIndex, 0);
	assert.match(figure.textContent!, /some values can't be drawn as numbers/);
	const empty = await show(page, { kind: "bars", title: "Nothing" });
	assert.ok(empty.querySelector("table") === null);
	assert.match(empty.textContent!, /It came without data to draw/);
});

it("a stranger's text stays text", async () => {
	const page = await open();
	const figure = await show(page, samples.HOSTILE);
	assert.ok(figure.querySelector("a, img, script") === null);
	assert.match(figure.textContent!, /https:\/\/bad\.example\/steal/, "an address as it was given, not to be pressed");
});

it("moves as it arrives, and not when shown again or after a reload", async () => {
	const page = await open();
	const call = callOf(samples.BARS);
	assert.equal((await show(page, samples.BARS, call)).dataset.visualMoves, "true");
	assert.equal((await show(page, samples.BARS, call)).dataset.visualMoves, undefined);
	const now = Date.now();
	assert.equal(arriving("a", now - 100, now, now - 5000), true);
	assert.equal(arriving("a", now - 100, now, now - 50), false, "the page opened after it: a reload");
	assert.equal(arriving("a", now - 60_000, now, now - 90_000), false, "an old drawing opened later");
	assert.equal(arriving("a", undefined, now, 0), false);
});

it("copies a drawing's data with one press, and has nothing to copy without data", async () => {
	const page = await open();
	await show(page, samples.LINE);
	await page.user.click(page.screen.getByRole("button", { name: "Copy data" }));
	const copied = await navigator.clipboard.readText();
	assert.deepEqual(copied.split("\n").slice(0, 2), [
		"\tWeb (errors a day)\tMobile (errors a day)",
		"1 Dec\t1240\t820",
	]);
	assert.equal(copied.split("\n")[4], "4 Dec\t\t830");
	const rows = Array.from({ length: 45 }, (_, at) => ({ name: `r${at}`, cells: ["a", "b"] }));
	await show(page, { kind: "compare", title: "Long", options: ["x", "y"], rows });
	await page.user.click(page.screen.getByRole("button", { name: "Copy data" }));
	assert.match(
		await navigator.clipboard.readText(),
		/r39\ta\tb\n5 more rows not shown\.$/,
		"it says what it leaves out",
	);
	await show(page, { kind: "bars", title: "Nothing" });
	assert.ok(page.screen.queryByRole("button") === null);
});
