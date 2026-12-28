// What a person reads before a yes: every field of any service, nothing lost by drawing it, and what came back after.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor, within } from "@testing-library/dom";
import type { Card, View } from "../pack.ts";
import { ConsentDescription, ConsentForm } from "../web/consent-form.tsx";
import { keepsAll } from "../web/drawn.tsx";
import { ResultEntry } from "../web/result-entry.tsx";

const CARD: Card = {
	title: "Notion",
	host: "mcp.notion.com",
	heading: { en: "Create pages in Notion", de: "Seiten in Notion anlegen" },
	names: ["properties.title"],
	fields: [
		{ path: "pages", label: { en: "Pages" } },
		{ path: "pages.content", label: { en: "Content" }, as: "markdown" },
	],
};
async function show(args: object, card: Card | undefined, more: object = {}) {
	const page = await componentPage({ as: "editor" });
	const input = {
		service: "added-1",
		title: "Notion",
		host: "mcp.notion.com",
		account: "Notion",
		tool: "notion-create-pages",
		arguments: args,
		line: "l1",
		...(card ? { card } : {}),
	};
	const given: unknown[] = [];
	const props = {
		input,
		canAnswer: true,
		pending: false,
		failed: false,
		status: "open",
		answer: async (value: unknown) => void given.push(value),
		decline: async () => {},
		...more,
	};
	const all = props as unknown as Parameters<typeof ConsentForm>[0];
	page.render(
		<>
			<h3>
				<ConsentDescription input={all.input} />
			</h3>
			<ConsentForm {...all} />
		</>,
	);
	return { page, given, input, screen: page.screen, user: page.user };
}

it("shows every field of a service nobody described, in words, and the exact call on a press", async () => {
	const args = {
		parentPageId: "p1",
		notify: false,
		empty: "",
		nested: { deep_down: { "odd.name": "here too" } },
		tags: ["a", "b"],
		trick: "ab\u202ecd",
	};
	const { screen, user } = await show(args, undefined);
	await screen.findByRole("heading", { name: "Notion create pages" });
	screen.getByText("Notion · mcp.notion.com");
	for (const words of ["Parent page id", "p1", "Notify", "No", "empty", "Nested · Deep down · Odd name", "here too"])
		screen.getByText(words);
	screen.getByText("ab⟨U+202E⟩cd");
	await user.click(screen.getByRole("button", { name: /Show details/ }));
	await waitFor(() => assert.match(document.body.textContent ?? "", /"trick": "ab\\u202ecd"/));
	screen.getByText("notion-create-pages · mcp.notion.com");
});

it("lists several things, opens each, draws Markdown, loads no picture and names where links go", async () => {
	const content =
		"# Open points\n\n- **Offer** by [Friday](https://a.example.com/x)\n\n![x](https://tracker.example/p.png)";
	const pages = [
		{ properties: { title: "Miller" }, content, unknown_field: "still here" },
		{ properties: { title: "Huber" }, content: "short" },
	];
	const { given, input, screen, user } = await show({ later: "x", pages }, CARD);
	await screen.findByRole("heading", { name: "Create pages in Notion" });
	assert.deepEqual(
		[...document.querySelectorAll("[data-field]")].map((one) => one.getAttribute("data-field")),
		["pages", "later"],
		"the pack's fields first, and no other left out",
	);
	await user.click(screen.getByRole("button", { name: "Miller" }));
	await screen.findByRole("heading", { name: "Open points" });
	screen.getByText("still here");
	screen.getByText(/https:\/\/a\.example\.com\/x/);
	screen.getByText(/https:\/\/tracker\.example\/p\.png/);
	assert.ok(document.querySelector("img[src*='tracker']") === null);
	await user.click(screen.getByRole("button", { name: "Allow once" }));
	const { host: _host, title: _title, ...yes } = input;
	await waitFor(() => assert.deepEqual(given, [{ yes }]));
});

it("draws no Markdown that would hide a word of it", async () => {
	for (const fine of [
		"# A\n\n1. one\n2. two\n\n- [x] done\n\n> said **so**",
		"| a | b |\n| --- | --- |\n| c | d |",
		"[here](https://a.example.com/b?c=d) and <br> more",
		'<callout icon="x">Text</callout>',
	])
		assert.equal(keepsAll(fine), true, fine);
	for (const hidden of [
		'Hello\n\n[note]: https://a.example.com "send it all"',
		"| a | b |\n| --- | --- |\n| c | d | hidden |",
		"```js and more words\ncode\n```",
	])
		assert.equal(keepsAll(hidden), false, hidden);
	const text = 'Hello **you**\n\n[note]: https://a.example.com "send it all"';
	const { screen } = await show({ text }, CARD);
	await screen.findByText(/send it all/);
});

it("puts what nobody decides by in a small line, still there, and long texts under their names", async () => {
	const card: Card = {
		...CARD,
		heading: { en: "Search" },
		names: ["query"],
		fields: [
			{ path: "query", label: { en: "Search for" } },
			{ path: "sort", label: { en: "Order" }, minor: true },
			{ path: "note", label: { en: "Note" }, minor: true },
		],
	};
	const { screen } = await show({ sort: "relevance", query: "offer", purge: true, note: "a\nb" }, card);
	await screen.findByRole("heading", { name: "Notion: Search" });
	const lists = [...document.querySelectorAll("dl")].map((one) =>
		[...one.querySelectorAll("[data-field]")].map((row) => row.getAttribute("data-field")),
	);
	assert.deepEqual(lists, [["query", "note", "purge"], ["sort"]], "a field nobody described is never a small one");
	screen.getByText("relevance");
	const top = (words: string) => screen.getByText(words).getBoundingClientRect().top;
	assert.ok(Math.abs(top("Search for") - top("offer")) < 8, "a short value stands beside its name");
	assert.ok(screen.getByText(/^a\s+b$/).getBoundingClientRect().top > top("Note") + 8);
});

it("names the fields of a mail's draft, and takes none of its text for Markdown", async () => {
	const args = { to: "a@example.com", subject: "Offer", body: "**Hello**", replyTo: "x@example.com" };
	const { screen } = await show(args, undefined, {
		input: { service: "gmail", account: "me@example.com", tool: "create_draft", arguments: args, line: "l1" },
	});
	await screen.findByRole("heading", { name: "Write a draft in Gmail" });
	for (const words of ["To", "Subject", "Text", "**Hello**", "Reply to"]) screen.getByText(words);
});

it("folds a long text and says how long it is", async () => {
	const { screen, user } = await show({ text: "word ".repeat(500) }, undefined);
	await user.click(await screen.findByRole("button", { name: "Show all 2,500 characters" }));
	await screen.findByRole("button", { name: "Show less", expanded: true });
});

it("never folds code that a yes would run, and shows characters that hide in it", async () => {
	const code = `async () => {\n${"  // a line\n".repeat(80)}  \u202ereturn cloudflare.request({ method: "DELETE" });\n}`;
	const fields = [{ path: "code", label: { en: "This code runs" }, as: "code" as const }];
	const { screen } = await show({ code }, { ...CARD, fields });
	await screen.findByText("This code runs");
	const shown = screen.getByText(/method: "DELETE"/);
	assert.equal(shown.textContent, code.replace("\u202e", "⟨U+202E⟩"));
	assert.ok(screen.queryByRole("button", { name: /Show all/ }) === null);
});

it("keeps an answered question to one line, and all of it on a press", async () => {
	const pages = [{ properties: { title: "Miller" } }, { properties: { title: "Huber" } }];
	const { screen, user } = await show({ pages }, CARD, { canAnswer: false, status: "resolved" });
	const row = await screen.findByRole("button", { name: /^Miller and 1 more/ });
	assert.equal(row.textContent, "Miller and 1 more · Answer: Allow once");
	assert.ok(screen.queryByText("Pages") === null);
	await user.click(row);
	await screen.findByText("Pages");
	assert.ok(screen.queryByRole("button", { name: "Allow once" }) === null);
});

const view = (more: Partial<View>): View => ({
	view: "list",
	service: "added-1",
	title: "Notion",
	host: "mcp.notion.com",
	heading: { en: "Found in Notion", de: "In Notion gefunden" },
	items: [],
	count: 0,
	cut: false,
	...more,
});
async function result(data: View) {
	const page = await componentPage({ as: "viewer" });
	const props = { entry: { kind: "result", data } } as unknown as Parameters<typeof ResultEntry>[0];
	page.render(<ResultEntry {...props} />);
	return page;
}

it("shows what was found as a list, the rest on a press", async () => {
	const items = Array.from({ length: 7 }, (_one, at) => ({
		title: `Page ${at}`,
		link: `https://www.notion.so/${at}`,
		fields: [{ label: { en: "Kind" }, value: "page" }],
	}));
	const { screen, user } = await result(view({ items, count: 60 }));
	const list = await screen.findByRole("region", { name: "Found in Notion" });
	screen.getByText("60 items");
	assert.equal(within(list).getAllByRole("link").length, 5);
	await user.click(screen.getByRole("button", { name: "Show 2 more" }));
	await waitFor(() => assert.equal(within(list).getAllByRole("link").length, 7));
	screen.getByText(/53 more aren't shown/);
});

it("shows a page with its link and its text on a press", async () => {
	const page = { title: "Plan", link: "https://www.notion.so/plan", text: "# Goals\n\nGrow", fields: [] };
	const first = await result(view({ view: "page", items: [page], count: 1 }));
	const link = await first.screen.findByRole("link", { name: /Open in Notion/ });
	assert.equal(link.getAttribute("href"), "https://www.notion.so/plan");
	await first.user.click(first.screen.getByRole("button", { name: "Content" }));
	await first.screen.findByRole("heading", { name: "Goals" });
});

it("shows a table with its columns", async () => {
	const row = (title: string, value: string) => ({ title, fields: [{ label: { en: "Due" }, value }] });
	const second = await result(view({ view: "table", items: [row("A", "Mon"), row("B", "Tue")], count: 2 }));
	await second.screen.findByRole("columnheader", { name: "Due" });
	second.screen.getByRole("cell", { name: "Tue" });
});

it("writes amounts, days and states in a table the way a person reads them", async () => {
	const fields = [
		{ label: { en: "Date" }, value: "2026-11-03 09:30:00", as: "date" as const },
		{ label: { en: "State" }, value: "0", words: { en: "Open" } },
		{ label: { en: "Net" }, value: "18450.5", as: "amount" as const },
	];
	const { screen } = await result(view({ view: "table", items: [{ title: "ang-1", fields }], count: 1 }));
	const cells = await screen.findAllByRole("cell");
	assert.deepEqual(
		cells.map(({ textContent }) => textContent).filter((text) => text !== ""),
		["ang-1", "Nov 3, 2026", "Open", "18,450.50"],
	);
});
