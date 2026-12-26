// Comments in a real chat: Pi's own transcript and message box over a real session's worker, in a page of a real
// browser. What needs a reload, a finger or the coding app is in `chat.test.ts`.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { invalid } from "@earendil-works/pi-roam/v1";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { SessionComposer, Transcript, TranscriptDock } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor, within } from "@testing-library/dom";
import type { ComponentProps } from "react";
import { makeSession, say } from "./session.node.ts";

const PLAN = `The plan:

1. Read the orders in pages of 500.
2. Write them as \`CSV\`.

\`\`\`ts
const page = await read(500);
await write(page);
\`\`\`

| Format | Size |
| --- | --- |
| CSV | 12 MB |

The file is kept for a day. After a day it is deleted.`;

type Place = Pick<ComponentProps<typeof SessionComposer>, "session" | "conversation">;

function Chat(place: Place) {
	return (
		<div style={{ display: "flex", flexDirection: "column", height: 760, width: 900 }}>
			<Transcript {...place} />
			<TranscriptDock>
				<SessionComposer {...place} />
			</TranscriptDock>
		</div>
	);
}

/** A chat in which `said` was said and answered with `script`, shown. */
async function chat(said: readonly string[], script: readonly string[]) {
	const page = await componentPage({ as: "admin" });
	const me = { person: page.person, name: page.name };
	const place = await makeSession(page.team, me, script);
	await say(place.session, place.conversation, me, said);
	page.render(<Chat {...place} />);
	const field = await page.screen.findByRole("textbox", { name: /message/i });
	await waitFor(() => assert.equal(document.querySelectorAll('[data-transcript-answer="final"]').length, said.length));
	return { page, field, place, ...hands(page) };
}

/** What a person does with comments, on `page`. */
function hands(page: ComponentPage) {
	const button = (name: string | RegExp) => page.screen.findByRole("button", { name });
	const list = () => document.querySelector<HTMLElement>("[data-annotations-list]");
	const select = (from: string, to = from, nth = 0) => {
		const { start } = placeOf(from, nth);
		const { end } = placeOf(to, nth);
		// A turn of the wheel tells Pi's list to leave its end; else it goes back there, and the button moves with it.
		const wheel = new WheelEvent("wheel", { deltaY: -1, bubbles: true });
		document.querySelector("[data-transcript-scroller]")!.dispatchEvent(wheel);
		start.node.parentElement?.scrollIntoView({ block: "center" });
		getSelection()!.setBaseAndExtent(start.node, start.offset, end.node, end.offset);
	};
	const comment = async (text: string) => {
		await page.user.click(await button("Comment"));
		await page.user.type(await page.screen.findByRole("textbox", { name: "Your comment" }), text);
		await page.user.click(await button("Add"));
		await waitFor(() => assert.ok(document.querySelector("[data-annotations-form]") === null));
	};
	return {
		button,
		list,
		select,
		comment,
		open: async () => page.user.click(await button(/comments? to send/)),
		rows: () => [...(list()?.querySelectorAll("li") ?? [])].map((row) => row.textContent),
		marked: () => [...(CSS.highlights.get("edgardo-annotations") ?? [])].map(String),
		gone: () => waitFor(() => assert.ok(list() === null, "the list is gone")),
		sent: () => [...document.querySelectorAll("[data-annotations-sent] > *")].map((each) => each.textContent),
	};
}

/** Where `words` start and end in the chat, the `nth` time (from 0), whatever elements they are drawn in. */
function placeOf(words: string, nth: number) {
	const root = document.querySelector("[data-transcript]")!;
	const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
	const nodes: { readonly node: Text; readonly at: number }[] = [];
	let text = "";
	for (let node = walker.nextNode() as Text | null; node !== null; node = walker.nextNode() as Text | null) {
		nodes.push({ node, at: text.length });
		text += node.data;
	}
	let start = text.indexOf(words);
	for (let left = nth; left > 0; left--) start = text.indexOf(words, start + 1);
	assert.ok(start >= 0, `"${words}" is not in the chat: ${text}`);
	const point = (index: number) => {
		const { node, at } = nodes.findLast(({ at }) => at < index)!;
		return { node, offset: index - at };
	};
	const from = nodes.findLast(({ at }) => at <= start)!;
	return { start: { node: from.node, offset: start - from.at }, end: point(start + words.length) };
}

it("collects from several messages, changes and removes, and sends all with what is typed", async () => {
	const { page, field, select, comment, open, rows, button, list, marked, gone, sent } = await chat(
		["Plan the export, keep it simple", "Go ahead"],
		[PLAN, "It runs now.", "Thanks."],
	);
	select("day", "day", 1);
	await comment("Make it a week.");
	select("keep it simple");
	await comment("No new tables.");
	select("It runs now");
	await comment("Where?");
	assert.deepEqual(marked().sort(), ["It runs now", "day", "keep it simple"]);
	assert.equal(sent().length, 0, "nothing is sent yet");
	await open();
	assert.deepEqual(rows(), ["Youkeep it simpleNo new tables.", "AgentdayMake it a week.", "AgentIt runs nowWhere?"]);

	const [first, , last] = within(list()!).getAllByRole("listitem");
	await page.user.click(within(first!).getByRole("button", { name: "Edit" }));
	const edited = await page.screen.findByRole("textbox", { name: "Your comment" });
	await page.user.clear(edited);
	await page.user.type(edited, "No new tables, please.");
	await page.user.click(await button("Save"));
	await page.user.click(within(last!).getByRole("button", { name: "Remove" }));
	await waitFor(() =>
		assert.deepEqual(rows(), ["Youkeep it simpleNo new tables, please.", "AgentdayMake it a week."]),
	);
	assert.deepEqual(marked().sort(), ["day", "keep it simple"]);

	await page.user.type(field, "Change these two.");
	await page.user.click(await button("Send"));
	await waitFor(() => assert.deepEqual(sent(), ["keep it simpleNo new tables, please.", "dayMake it a week."]));
	await gone();
	assert.deepEqual(marked(), []);
	assert.equal(document.querySelectorAll('[data-transcript-user="own"]').length, 3, "one message");
	assert.match(
		[...document.querySelectorAll('[data-transcript-user="own"]')].at(-1)!.textContent!,
		/Change these two\./,
	);
	assert.equal(field.textContent?.trim().replace(/\u200B|\uFEFF/g, ""), "");
});

it("sends comments with nothing typed", async () => {
	const { page, select, comment, button, gone, sent } = await chat(["Hello"], ["Hello there.", "Fine."]);
	select("there");
	await comment("Where is there?");
	await page.user.click(await button("Send"));
	await waitFor(() => assert.deepEqual(sent(), ["thereWhere is there?"]));
	await gone();
});

it("keeps everything when a send fails, in the box and in the list", async () => {
	const { page, field, select, comment, open, rows, button, gone, sent } = await chat(
		["Hello"],
		["Hello there.", "Fine."],
	);
	select("Hello there");
	await comment("Say hi.");
	await open();
	await page.user.type(field, "Please");
	page.calls.refuse(AgentConversation, "submit", invalid("args", "The machine is away."));
	await page.user.click(await button("Send"));
	await page.screen.findByText(/The machine is away|failed/);
	await waitFor(() => assert.match(field.textContent!, /1 comment.*Please/));
	assert.deepEqual(rows(), ["AgentHello thereSay hi."]);
	assert.ok(document.querySelector("[data-annotations-away]") === null, "they go with the next try");
	await page.user.click(await button("Send"));
	await waitFor(() => assert.deepEqual(sent(), ["Hello thereSay hi."]));
	await gone();
});

it("keeps comments deleted from the box, says so, and puts them back", async () => {
	const { page, field, select, comment, open, rows, button } = await chat(["Hello"], ["Hello there."]);
	select("Hello there");
	await comment("Say hi.");
	await open();
	await page.user.click(field);
	await page.user.type(field, "x");
	await page.user.keyboard("{Backspace}{Backspace}{Backspace}{Backspace}");
	await page.screen.findByText("1 is not in the message box.");
	assert.doesNotMatch(field.textContent!, /comment/, "the mention leaves no words behind");
	assert.deepEqual(rows(), ["AgentHello thereSay hi."]);
	await page.user.click(await button("Put back"));
	await waitFor(() => assert.match(field.textContent!, /1 comment/));
	assert.ok(page.screen.queryByText("1 is not in the message box.") === null);
});

it("quotes lists, code and tables as they are written, and every message a selection reaches", async () => {
	const { select, comment, open, list } = await chat(["Plan it", "And then?"], [PLAN, "Nothing more."]);
	const quotes = () =>
		[...list()!.querySelectorAll("[data-annotations-comment]")].map(({ textContent }) => textContent);
	select("Read the orders", "as ");
	await comment("one");
	select("const page", "write(page);");
	await comment("two");
	select("Format", "12 MB");
	await comment("three");
	select("it is deleted", "Nothing");
	await comment("four");
	await open();
	assert.deepEqual(quotes(), [
		"Agent1. Read the orders in pages of 500. 2. Write them asone",
		"Agent``` const page = await read(500); await write(page); ```two",
		"AgentFormat | Size CSV | 12 MBthree",
		"Agentit is deleted.YouAnd then?AgentNothingfour",
	]);
});

it("the form: Escape and Cancel drop it, leaving it with something written keeps it", async () => {
	const { page, select, button, open, rows, list } = await chat(["Hello"], ["Hello there."]);
	const write = async (words: string) => {
		select("there");
		await page.user.click(await button("Comment"));
		await page.user.type(await page.screen.findByRole("textbox", { name: "Your comment" }), words);
	};
	const closed = () => waitFor(() => assert.ok(document.querySelector("[data-annotations-form]") === null));
	await write("one");
	await page.user.keyboard("{Escape}");
	await closed();
	await write("two");
	await page.user.click(await button("Cancel"));
	await closed();
	assert.ok(list() === null);
	await write("three");
	await page.user.click(document.querySelector("[data-transcript-scroller]")!);
	await closed();
	await write("four");
	await page.user.keyboard("{Control>}{Enter}{/Control}");
	await closed();
	await open();
	assert.deepEqual(rows(), ["Agenttherethree", "Agenttherefour"]);
});

it("comments with the keyboard alone, and speaks Spanish", async () => {
	const { page, select } = await chat(["Hello"], ["Hello there."]);
	await page.setLanguage("es");
	document.querySelector<HTMLElement>("[data-transcript-scroller]")!.focus();
	select("there");
	await page.screen.findByRole("button", { name: "Comentar" });
	await page.user.keyboard("{Control>}{Alt>}c{/Alt}{/Control}");
	await page.user.type(await page.screen.findByRole("textbox", { name: "Tu comentario" }), "¿Dónde?");
	await page.user.keyboard("{Control>}{Enter}{/Control}");
	await page.screen.findByRole("button", { name: /1 comentario por enviar/ });
});
