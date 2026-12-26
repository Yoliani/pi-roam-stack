// The conversation's view in a page of a real browser, on a server whose `agy` is the scripted agent: a person sends,
// approves, and picks a model; a reader only reads.
// roam-test: server test/fake-antigravity.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import type { Saved } from "../agy/run.ts";
import { ConversationKind, ConversationView } from "../contract.ts";
import { store, workFolder } from "./conversation.node.ts";

/** As a turn before left it. */
const SAVED: Omit<Saved, "folder"> = {
	session: "s1",
	turn: 1,
	error: "",
	entries: [
		{ kind: "user", text: "Hi" },
		{ kind: "agent", text: "Hello **world** <img src=x onerror=alert(1)>" },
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
const DETAIL = '{\n  "CommandLine": "rm -rf build"\n}';

/** A page showing a conversation in Team with `SAVED` stored. */
async function shown() {
	const page = await componentPage({
		as: "editor",
		builtIns: ["things", "preferences", "environments", "mentions", "sessions", "transcript"],
	});
	const folder = await workFolder();
	const conversation = await page.make(ConversationKind, { name: "Test", input: { folder } });
	await store(conversation, { ...SAVED, folder });
	page.show(conversation, ConversationView);
	await page.screen.findByLabelText("Model");
	await page.loaded();
	return page;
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
	await page.user.click(page.screen.getByLabelText("Message Antigravity"));
	await page.user.keyboard(`${text}{Enter}`);
}

it("sends with Enter, sets the model, and draws an answer as Markdown, its raw HTML as text", async () => {
	const page = await shown();
	// The Markdown engine loads after the first paint.
	assert.equal((await found("[data-antigravity-answer] strong")).textContent, "world");
	const answer = await found("[data-antigravity-answer]");
	assert.ok(answer.textContent?.includes("<img src=x onerror=alert(1)>"));
	assert.ok(answer.querySelector("img") === null);
	page.screen.getByRole("button", { name: "Copy answer" });
	await send(page, "Go on");
	await page.screen.findByText("Hello");
	await found("[data-antigravity-status=idle]");
	assert.deepEqual(acts(page), [["prompt", { text: "Go on" }]]);
	// The browser's own list is no part of the page: a letter picks the option it begins.
	const model = page.screen.getByLabelText<HTMLSelectElement>("Model");
	assert.equal(model.value, "neon");
	model.focus();
	await page.user.keyboard("c");
	await waitFor(() => assert.equal(acts(page).length, 2));
	assert.deepEqual(acts(page)[1], ["configure", { id: "model", value: "carbon" }]);
	// The value is the server's: it took it.
	await waitFor(() => assert.ok(model.value === "carbon" && !model.disabled));
});

it("shows a question whole and answers it; without Approve there is no answer to give", async () => {
	const page = await shown();
	await send(page, "ask");
	assert.equal((await found("[data-antigravity-question] pre")).textContent, DETAIL);
	await page.user.click(page.screen.getByRole("button", { name: "Deny" }));
	// Antigravity heard it: it answers with the option it got.
	await page.screen.findByText("deny");
	await found("[data-antigravity-status=idle]");
	assert.deepEqual(acts(page), [
		["prompt", { text: "ask" }],
		["answer", { permission: "1", option: "deny" }],
	]);
	await send(page, "ask");
	await page.screen.findByRole("button", { name: "Allow" });
	await page.setRole("viewer");
	await waitFor(() => assert.ok(page.screen.queryByRole("button", { name: "Allow" }) === null));
	assert.equal((await found("[data-antigravity-question] pre")).textContent, DETAIL);
	assert.ok(page.screen.queryByRole("button", { name: "Deny" }) === null);
});
