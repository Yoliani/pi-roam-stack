// The conversation's view in a page of a real browser, on a server whose harnesses are the scripted agent: a person
// sends, approves, and picks a model; a reader only reads.
// roam-test: server test/fake-harnesses.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import type { Saved } from "../acp/run.ts";
import { type ConversationId, ConversationKind, ConversationView } from "../contract.ts";
import { CONVERSATION_READ, ConversationScreen } from "../conversation-view.tsx";
import { store, workFolder } from "./conversation.node.ts";

/** As a turn before left it. The calls' statuses are version 1's. */
const SAVED: Omit<Saved, "folder"> = {
	harness: "opencode",
	session: "s1",
	turn: 1,
	error: "",
	entries: [
		{ kind: "user", text: "Hi" },
		{ kind: "agent", text: "Hello **world** <img src=x onerror=alert(1)>" },
		{ kind: "thought", text: "hm" },
		{
			kind: "tool",
			call: "c1",
			title: "Read file",
			tool: "read",
			status: "completed",
			output: "a.txt",
			input: '{"path":"a.txt"}',
		},
		{ kind: "tool", call: "c2", title: "Run command", status: "failed", output: "boom" },
	],
	settings: [
		{
			id: "model",
			name: "Model",
			value: "neon",
			options: [
				{ value: "neon", name: "Neon" },
				{ value: "carbon", name: "Carbon" },
			],
		},
	],
	chosen: {},
};
/** All the scripted agent's question says it would do. */
const DETAIL = '{\n  "command": "rm -rf build"\n}';

const BUILT_INS = ["things", "preferences", "environments", "mentions", "sessions", "transcript"];

/** A page, and a conversation in Team with `SAVED` stored. */
async function opened() {
	const page = await componentPage({ as: "editor", builtIns: BUILT_INS });
	const folder = await workFolder();
	const conversation = await page.make(ConversationKind, { name: "Test", input: { harness: "opencode", folder } });
	await store(conversation, { ...SAVED, folder });
	return { page, conversation, folder };
}
/** The same, shown in its view. */
async function shown() {
	const all = await opened();
	all.page.show(all.conversation, ConversationView);
	await all.page.screen.findByRole("combobox", { name: "Model" });
	await all.page.loaded();
	return all;
}

/** What the page asked of the conversation, in order. */
const acts = (page: ComponentPage) =>
	page.calls.log
		.filter(({ contract }) => contract === ConversationKind.name)
		.map(({ method, args }) => [method, ...args]);

/** The element `selector` matches, once it is there. */
const found = (selector: string) =>
	waitFor(() => {
		const element = document.querySelector<HTMLElement>(selector);
		assert.ok(element !== null, `no ${selector}`);
		return element;
	});

async function send(page: ComponentPage, text: string) {
	await page.user.click(page.screen.getByLabelText("Message OpenCode"));
	await page.user.keyboard(`${text}{Enter}`);
}

async function pickCarbon(page: ComponentPage) {
	await page.user.click(page.screen.getByRole("combobox", { name: "Model" }));
	await page.user.click(await page.screen.findByRole("option", { name: "Carbon" }));
}

it("draws answers as Markdown (raw HTML as text), its calls as the transcript's rows, and sends with Enter", async () => {
	const { page, folder } = await shown();
	const strong = await found("[data-harness-answer] strong");
	assert.equal(strong.textContent, "world");
	const answer = await found("[data-harness-answer]");
	assert.ok(answer.textContent?.includes("<img src=x onerror=alert(1)>"));
	assert.ok(answer.querySelector("img") === null);
	page.screen.getByText(`OpenCode · ${folder}`);
	assert.equal(page.screen.getByRole("img", { name: "OpenCode" }).getAttribute("data-harness-logo"), "opencode");
	// A tool call is a line that opens its input and output; version 1's statuses read as ours.
	assert.equal(document.querySelector("[data-harness-call=c1]")?.getAttribute("data-harness-tool"), "done");
	assert.equal(document.querySelector("[data-harness-call=c2]")?.getAttribute("data-harness-tool"), "error");
	assert.ok(page.screen.queryByText('{"path":"a.txt"}') === null);
	await page.user.click(page.screen.getByText("Read file"));
	await page.screen.findByText('{"path":"a.txt"}');
	await page.screen.findByText("a.txt");
	assert.ok(page.screen.queryByText("hm") === null);
	await page.user.click(page.screen.getByText("Thinking"));
	await page.screen.findByText("hm");
	await send(page, "Go on");
	await page.screen.findByText("Hello");
	await found("[data-harness-status=idle]");
	assert.deepEqual(acts(page), [["prompt", { text: "Go on" }]]);
	await pickCarbon(page);
	await waitFor(() => assert.equal(page.screen.getByRole("combobox", { name: "Model" }).textContent, "Carbon"));
	assert.deepEqual(acts(page).slice(1), [["configure", { id: "model", value: "carbon" }]]);
});

it("reads its settings as text without Approve", async () => {
	const { page } = await shown();
	await page.setRole("viewer");
	await waitFor(() => assert.ok(page.screen.queryByRole("combobox", { name: "Model" }) === null));
	assert.equal(document.querySelector("[data-harness-setting=model]")?.textContent, "Neon");
});

// No role gives Send without Approve, so the view gets the server's conversation with Approve left out.
it("keeps the field without Approve", async () => {
	const { page, conversation } = await opened();
	page.render(<WithoutApprove conversation={conversation} page={page} />);
	await page.screen.findByLabelText("Message OpenCode");
	assert.equal(document.querySelector("[data-harness-setting=model]")?.textContent, "Neon");
	assert.ok(page.screen.queryByRole("combobox", { name: "Model" }) === null);
});

/** The view has no address of its own. */
const ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

function WithoutApprove({ page, conversation }: { page: ComponentPage; conversation: ConversationId }) {
	const thing = useThing(ConversationKind, page.team, conversation, CONVERSATION_READ);
	if (thing.kind !== "ready") return null;
	const { held } = thing;
	const can = { ...held.can, approve: undefined };
	return <ConversationScreen held={{ ...held, can }} route={ROUTE} thing={conversation} workspace={page.team} />;
}

it("says to a screen reader that it waits, from a region that was there before", async () => {
	const { page } = await shown();
	await send(page, "ask later");
	const region = await found("[data-harness-status=working] [aria-live=polite]");
	assert.equal(region.textContent, "");
	await pickCarbon(page);
	await waitFor(() => assert.equal(region.textContent, "Waiting for your answer"));
	assert.ok(region.isConnected);
});

it("shows a call cut with its turn as stopped, not failed", async () => {
	const { page } = await shown();
	await send(page, "hang in a tool");
	await found("[data-harness-call=h1][data-harness-tool=running]");
	await page.user.click(page.screen.getByRole("button", { name: "Stop" }));
	const row = await found("[data-harness-call=h1][data-harness-tool=cancelled]");
	assert.match(row.textContent ?? "", /Sleep.*Stopped/);
	assert.doesNotMatch(row.textContent ?? "", /Failed/);
});

it("shows a question whole and answers it; without Approve there is no answer to give", async () => {
	const { page } = await shown();
	await send(page, "ask");
	const question = await found("[data-harness-question] pre");
	assert.equal(question.textContent, DETAIL);
	await page.user.click(page.screen.getByRole("button", { name: "Deny" }));
	// The harness heard it: it answers with the option it got.
	await page.screen.findByText("deny");
	await found("[data-harness-status=idle]");
	assert.deepEqual(acts(page), [
		["prompt", { text: "ask" }],
		["answer", { permission: "1", option: "deny" }],
	]);
	await send(page, "ask");
	await page.screen.findByRole("button", { name: "Allow" });
	await page.setRole("viewer");
	await waitFor(() => assert.ok(page.screen.queryByRole("button", { name: "Allow" }) === null));
	assert.equal((await found("[data-harness-question] pre")).textContent, DETAIL);
	assert.ok(page.screen.queryByRole("button", { name: "Deny" }) === null);
});
