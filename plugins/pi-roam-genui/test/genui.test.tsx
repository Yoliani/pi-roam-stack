// Each part in a page of a real browser, in a real session: what a person reads and does, what a screen reader gets, and
// what a press sends.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { AgentConversation, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type ComponentPage,
	type ComponentPageOptions,
	componentPage,
} from "@earendil-works/pi-roam/v1/testing/component";
import type { CardCall, Label, ToolCall } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { COMPOSE_TOOL } from "../contract.ts";
import { ComposedCard, Composition } from "../drawing.tsx";
import { readComposed } from "../spec.ts";
import { card } from "../web.tsx";
import * as samples from "./samples.ts";

type Opened = { readonly page: ComponentPage; readonly session: SessionId };

async function open(as: ComponentPageOptions["as"] = "editor", more: ComponentPageOptions = {}): Promise<Opened> {
	const page = await componentPage({
		as,
		builtIns: ["mentions", "preferences", "sessions", "things", "transcript"],
		...more,
	});
	// Who makes a session may write in it.
	const by =
		as === "viewer" ? ({ kind: "system", as: "owner" } as const) : ({ kind: "person", person: page.person } as const);
	const made = await page.things.makeWorkspace({
		kind: SessionWorkspace.name,
		workspace: page.team,
		name: "The coffee shop",
		input: {},
		by,
	});
	return { page, session: made as unknown as SessionId };
}

let calls = 0;
const callOf = (session: SessionId, args: object): ToolCall => ({
	name: COMPOSE_TOOL,
	toolCall: `call-${++calls}`,
	args: { kind: "object", value: args as never },
	status: "done",
	session,
	output: "Shown.",
	images: [],
	diagnostics: [],
});

async function show({ page, session }: Opened, args: object, call = callOf(session, args)) {
	page.render(null);
	await waitFor(() => assert.ok(page.screen.queryByRole("figure") === null));
	page.render(<ComposedCard call={call} />);
	const figure = await page.screen.findByRole("figure");
	await page.loaded();
	return figure;
}

const press = async ({ page }: Opened, name: string | RegExp) => {
	const button = await page.screen.findByRole("button", { name });
	await waitFor(() => assert.ok(!(button as HTMLButtonElement).disabled));
	await page.user.click(button);
};

/** Does `act`, and answers the message it sends. The session has no model: the send is let go no further. */
async function saidBy({ page }: Opened, act: () => Promise<void>): Promise<string> {
	const sending = page.calls.hold(AgentConversation, "submit");
	await act();
	const { args } = await sending.made;
	sending.refuse(new Error("The test took it"));
	const { parts, whenBusy } = args[0] as { readonly parts: readonly string[]; readonly whenBusy: string };
	assert.equal(whenBusy, "steer");
	return parts.join("");
}

const rows = (table: Element) =>
	[...table.querySelectorAll("tr")].map((row) => [...row.children].map((cell) => cell.textContent));
const part = (type: string) => ({ items: samples.SHIPPING.items.filter((item) => item.type === type) });

it("a table sorts by a press on a name, up, down and back", async () => {
	const opened = await open();
	const figure = await show(opened, part("table"));
	const names = () =>
		rows(figure.querySelector("table")!)
			.slice(1)
			.map(([name]) => name);
	assert.deepEqual(rows(figure.querySelector("table")!)[1], ["Postal parcel", "4.90", "1–2 days", "Ready", "88"]);
	await press(opened, /Per box/);
	assert.deepEqual(names(), ["Bike courier", "Postal parcel", "Pick up at the shop"], "a number's largest first");
	assert.equal(
		opened.page.screen.getByRole("columnheader", { name: /Per box/ }).getAttribute("aria-sort"),
		"descending",
	);
	await press(opened, /Per box/);
	assert.deepEqual(names(), ["Pick up at the shop", "Postal parcel", "Bike courier"]);
	await press(opened, /Per box/);
	assert.deepEqual(names(), ["Postal parcel", "Bike courier", "Pick up at the shop"]);
});

it("a long table: filtered, opened whole, and its ticked rows sent by name", async () => {
	const opened = await open();
	const figure = await show(opened, samples.SERVICES);
	const { page } = opened;
	const count = () => figure.querySelectorAll("tbody tr").length;
	assert.equal(count(), 10);
	await press(opened, "Show all 18 rows");
	assert.equal(count(), 18);
	await page.user.type(page.screen.getByRole("textbox", { name: "Filter rows" }), "mail");
	await page.screen.findByText("3 rows found.");
	assert.equal(count(), 3);
	await press(opened, "Restart");
	await page.screen.findByText("Tick at least one row first.");
	await page.user.click(page.screen.getByRole("checkbox", { name: "Mail 2" }));
	await page.user.click(page.screen.getByRole("checkbox", { name: "Mail 1" }));
	assert.equal(await saidBy(opened, () => press(opened, "Restart (2)")), "Services: Restart\n- Mail 1\n- Mail 2");
	await page.screen.findByText("The test took it");
});

it("ticking a row leaves the sorting as it is, and sorting leaves the ticks", async () => {
	const opened = await open();
	const { page } = opened;
	const figure = await show(opened, samples.SERVICES);
	const first = () => figure.querySelector("tbody th")!.textContent;
	await page.user.click(page.screen.getByRole("checkbox", { name: "Mail 1" }));
	await press(opened, "Requests a day");
	assert.equal(first(), "Search 1");
	await page.user.click(page.screen.getByRole("checkbox", { name: "Search 1" }));
	await page.screen.findByRole("button", { name: "Restart (2)" });
	assert.equal(first(), "Search 1");
});

it("choices: a pick is sent with its question, by keyboard too, and stays through a reload", async () => {
	const opened = await open();
	const { page, session } = opened;
	const call = callOf(session, samples.SHIPPING);
	await show(opened, samples.SHIPPING, call);
	await press(opened, "Plan it");
	assert.equal((await page.screen.findByRole("alert")).textContent, "Pick one first.");
	assert.ok(page.screen.getByRole("radiogroup", { name: "Which one should the shop offer first?" }));
	page.screen.getAllByRole("radio")[0]!.focus();
	await page.user.keyboard("{ArrowDown}");
	await waitFor(() => assert.equal(page.screen.getAllByRole("radio")[1]!.getAttribute("aria-checked"), "true"));
	assert.equal(
		await saidBy(opened, () => press(opened, "Plan it")),
		"Ways to ship the beans: Which one should the shop offer first?\nBike courier",
	);
	await page.screen.findByText("The test took it");
	await show(opened, samples.SHIPPING, call);
	assert.equal(
		page.screen.getAllByRole("radio")[1]!.getAttribute("aria-checked"),
		"true",
		"drawn again, still picked",
	);
	assert.ok(page.screen.queryByText("Sent") === null, "a refused send isn't sent");
});

it("what was sent says so, and can be changed", async () => {
	const opened = await open("editor", { expectErrors: "the session has no model to answer with" });
	const { page } = opened;
	await show(opened, samples.SHIPPING);
	await page.user.click(page.screen.getByRole("radio", { name: /Postal parcel/ }));
	await press(opened, "Plan it");
	await page.screen.findByText("Sent");
	assert.ok(page.screen.getByRole("radio", { name: /Bike courier/ }).hasAttribute("data-disabled"));
	await press(opened, "Change");
	assert.ok(await page.screen.findByRole("button", { name: "Plan it" }));
});

it("a form: says what is missing, checks numbers, and sends what was filled in", async () => {
	const opened = await open();
	const { page } = opened;
	await show(opened, samples.BOOKING);
	const field = (name: RegExp) => page.screen.getByRole("textbox", { name }) as HTMLInputElement;
	await page.user.clear(field(/People/));
	await page.user.type(field(/People/), "40");
	await press(opened, "Book it");
	assert.equal((await page.screen.findByRole("alert")).textContent, "2 fields need a look.");
	assert.equal(document.activeElement, field(/Name of the group/), "the first one to fix has the focus");
	assert.ok(page.screen.getByText("At most 24"));
	await page.user.type(field(/Name of the group/), "Night readers");
	await page.user.clear(field(/People/));
	await page.user.type(field(/People/), "9");
	await page.user.type(field(/Budget/), "12,5");
	await page.user.click(page.screen.getByRole("checkbox", { name: "Dark" }));
	await page.user.click(page.screen.getByRole("checkbox", { name: "Light" }));
	await page.user.click(page.screen.getByRole("switch", { name: "Snacks" }));
	assert.equal(
		await saidBy(opened, () => press(opened, "Book it")),
		[
			"Tasting evening: Book it",
			"Name of the group: Night readers",
			"Date: 2026-02-12",
			"People: 9",
			"Budget each: 12,5 €",
			"Room: Bar",
			"Roasts to try:\n- Light\n- Dark",
			"Snacks: No",
		].join("\n"),
	);
	await page.screen.findByText("The test took it");
});

it("a form that calculates follows its sliders and sends nothing", async () => {
	const opened = await open();
	const figure = await show(opened, samples.WHAT_IF);
	assert.match(figure.textContent!, /A month€158\.33A kilo€1\.32/);
	const slider = opened.page.screen.getByRole("slider", { name: /Years/ });
	assert.equal(slider.getAttribute("aria-valuetext"), "5");
	slider.focus();
	await opened.page.user.keyboard("{ArrowRight}");
	await waitFor(() => assert.match(figure.textContent!, /A month€131\.94/));
	assert.ok(opened.page.screen.queryByRole("button") === null);
});

it("a secret is never asked for, and says so", async () => {
	const opened = await open();
	const figure = await show(opened, samples.BROKEN);
	assert.equal(opened.page.screen.getAllByRole("textbox").length, 1);
	assert.match(figure.textContent!, /Left out: API key\. A form here never asks for passwords, keys or codes\./);
	assert.match(figure.textContent!, /This part couldn't be drawn\. What it says:type: map/);
	assert.deepEqual(rows(figure.querySelector("table")!)[2], ["Tue", "about 90"]);
});

it("a stranger's text stays text: no script, no frame, no picture, no command", async () => {
	const opened = await open();
	const figure = await show(opened, samples.HOSTILE);
	assert.ok(figure.querySelector("script, iframe, img, [onclick], a[href^='javascript']") === null);
	assert.match(figure.textContent!, /<script>alert\(1\)<\/script>/);
	assert.deepEqual(
		[...figure.querySelectorAll("a")].map(({ href }) => href),
		["https://bad.example/pixel.png", "https://good.example/"],
	);
	const asked = performance.getEntriesByType("resource").filter(({ name }) => /example/.test(name));
	assert.deepEqual(asked, []);
	assert.match(await saidBy(opened, () => press(opened, "/deploy production")), /^<img.*>: \/deploy production$/);
	await opened.page.screen.findByText("The test took it");
});

it("whoever may not write in the session can't press either", async () => {
	const opened = await open("viewer");
	await show(opened, samples.SHIPPING);
	await opened.page.screen.findByText("You can't write in this session.", {}, { timeout: 4000 }).catch(() => {
		throw new Error(document.title + JSON.stringify((globalThis as { dbg?: unknown }).dbg));
	});
	assert.ok((opened.page.screen.getByRole("button", { name: "Plan it" }) as HTMLButtonElement).disabled);
});

it("a quiz answers on the page and sends only its result", async () => {
	const opened = await open();
	const { page } = opened;
	const figure = await show(opened, samples.QUIZ);
	assert.doesNotMatch(figure.textContent!, /Sour means/);
	await press(opened, /Grind finer/);
	await page.screen.findByText(/Sour means too little/);
	await press(opened, /Boiling/);
	await page.screen.findByText("1 of 2 right");
	assert.ok(page.screen.getByRole("button", { name: /About 94 °C.*Right/ }));
	assert.equal(
		await saidBy(opened, () => press(opened, "Send result")),
		"Brewing basics\n1 of 2 right\nHow hot is the water for a filter coffee?: Boiling, 100 °C (Not quite)",
	);
	await page.screen.findByText("The test took it");
	await press(opened, "Start over");
	await waitFor(() => assert.doesNotMatch(figure.textContent!, /Sour means/));
});

it("a line is read point by point with the arrow keys", async () => {
	const opened = await open();
	const figure = await show(opened, samples.CHARTS);
	const reader = opened.page.screen.getByRole("slider", { name: "Point on the line" });
	assert.equal(reader.getAttribute("aria-valuetext"), "14 Dec: Shop 25 kg, Online 61 kg");
	reader.focus();
	await opened.page.user.keyboard("{ArrowLeft}{ArrowLeft}{ArrowLeft}");
	await waitFor(() => assert.equal(reader.getAttribute("aria-valuetext"), "11 Dec: Shop no data, Online 58 kg"));
	const bars = [...figure.querySelectorAll<HTMLElement>("[data-genui-bar]")].slice(0, 4);
	assert.deepEqual(
		bars.map(({ style }) => style.inlineSize),
		["85.333%", "56.333%", "41.833%", "30.5%"],
	);
	assert.match(figure.textContent!, /Shop.*Whole beans: 38%Ground: 47%Capsules: 15%/);
});

it("tabs and folds by keyboard, and what is open stays", async () => {
	const opened = await open();
	const { page, session } = opened;
	const call = callOf(session, samples.REVIEW);
	const figure = await show(opened, samples.REVIEW, call);
	page.screen.getByRole("tab", { name: "Cause" }).focus();
	await page.user.keyboard("{ArrowRight}{Enter}");
	await waitFor(() => assert.ok(figure.querySelector("[data-genui-part=diagram]")));
	await press(opened, "Files that call it");
	await page.screen.findByText("export/csv.ts");
	await show(opened, samples.REVIEW, call);
	assert.equal(page.screen.getByRole("tab", { name: "How it goes" }).getAttribute("aria-selected"), "true");
	assert.ok(page.screen.getByText("export/csv.ts"));
});

it("an update of the panel keeps the tab, and an answer only while the question is the same", async () => {
	const { page, session } = await open();
	const draw = (tests: string, question: string) =>
		page.render(
			<Composition
				composed={readComposed({
					title: "Release",
					panel: true,
					items: [
						{ type: "stats", stats: [{ label: "Tests", value: tests }] },
						{
							type: "tabs",
							tabs: ["One", "Two"].map((name) => ({ name, items: [{ type: "text", text: `In ${name}` }] })),
						},
						{ type: "choices", question, options: ["Yes", "No"] },
					],
				})}
				panel
				place="panel"
				session={session}
			/>,
		);
	const picked = () => page.screen.getByRole("radio", { name: "Yes" }).getAttribute("aria-checked");
	draw("1", "Ship it?");
	await page.user.click(await page.screen.findByRole("tab", { name: "Two" }));
	await page.user.click(page.screen.getByRole("radio", { name: "Yes" }));
	await waitFor(() => assert.equal(picked(), "true"));
	draw("2", "Ship it?");
	await page.screen.findByText("2");
	assert.ok(page.screen.getByText("In Two"));
	assert.equal(picked(), "true");
	draw("3", "Roll it back?");
	await page.screen.findByText("Roll it back?");
	assert.ok(page.screen.getByText("In Two"));
	assert.equal(picked(), "false");
});

it("without a place beside the chat, the panel's content stands in it", async () => {
	const opened = await open();
	const figure = await show(opened, samples.DASHBOARD);
	assert.match(figure.textContent!, /Release 2\.4/);
	const [tests] = opened.page.screen.getAllByRole("meter");
	assert.equal(tests!.getAttribute("aria-valuetext"), "409 / 412");
	assert.match(figure.textContent!, /Fix the export \(failed\)/);
});

it("speaks Spanish", async () => {
	const opened = await open("editor", { language: "es", expectErrors: "Pi's own texts have no Spanish" });
	const figure = await show(opened, samples.SHIPPING);
	assert.match(figure.textContent!, /Recomendado/);
	assert.match(figure.textContent!, /7,50/);
	await press(opened, "Plan it");
	assert.equal((await opened.page.screen.findByRole("alert")).textContent, "Elige una primero.");
});

it("the step says it prepares until it shows", async () => {
	const said = (label: Label) => [label.verb.key, label.object];
	const call = (status: CardCall["status"], value: object): CardCall => ({
		name: COMPOSE_TOOL,
		args: { kind: "object", value: value as never },
		status,
		session: "s" as SessionId,
	});
	assert.deepEqual(said(card.running!(call("pending", samples.QUIZ))), ["preparing", "Brewing basics"]);
	assert.deepEqual(said(card.running!(call("pending", {}))), ["preparingPlain", undefined]);
	assert.deepEqual(said(card.describe!(call("done", samples.QUIZ))), ["showed", "Brewing basics"]);
});
