// The conversation's view on page stand-ins: a person sends, approves, and picks a model; a reader only reads.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { type Conversation, ConversationKind, ConversationView } from "../contract.ts";
import antigravityWeb from "../web.tsx";

const pi = ids.workspace("pi");
const thing = ids.thing("c1", ConversationKind);

const IDLE: Conversation = {
	folder: "/work",
	status: "idle",
	turn: 1,
	error: "",
	entries: [
		{ kind: "user", text: "Hi" },
		{ kind: "agent", text: "Hello **world** <img src=x onerror=alert(1)>" },
	],
	permissions: [],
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
};
const ASKING: Conversation = {
	...IDLE,
	status: "waiting",
	permissions: [
		{
			id: "1",
			title: "Run command",
			detail: "rm -rf build",
			options: [
				{ id: "allow", name: "Allow", allows: true },
				{ id: "deny", name: "Deny", allows: false },
			],
		},
	],
};

function Page() {
	return <PageView current page={usePageView()} />;
}

let page: PageStandIns;
let calls: unknown[];
const conversation = standInValue<Conversation>(IDLE);

beforeEach(async () => {
	calls = [];
	conversation.set(IDLE);
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing, kind: ConversationKind.name, name: "Test", ticks: ["read", "write", "approve"] }],
			},
			serve: [
				standIn(ConversationKind, ({ self }) => ({
					conversation: () => conversation.watch(self),
					prompt: async ({ text }) => {
						calls.push(["prompt", text]);
						return { turn: 2 };
					},
					stop: async () => null,
					answer: async (args) => {
						calls.push(["answer", args]);
						return null;
					},
					configure: async (args) => {
						calls.push(["configure", args]);
						return null;
					},
				})),
			],
			builtIns: ["things", "preferences", "transcript"],
			facets: [{ name: "antigravity", facet: antigravityWeb }],
			address: `/w/${pi}/t/${thing}?view=${ConversationView}`,
		},
		context,
	);
	page.render(<Page />);
});
afterEach(() => page.close(context));

it("sends with Enter, sets the model, and draws an answer as Markdown, its raw HTML as text", async () => {
	const answer = await waitFor(() => {
		const found = document.querySelector("[data-antigravity-answer]");
		// The Markdown engine loads after the first paint.
		assert.ok(found);
		assert.ok(found.querySelector("strong"));
		return found;
	});
	assert.equal(answer.querySelector("strong")?.textContent, "world");
	assert.ok(answer.textContent?.includes("<img src=x onerror=alert(1)>"));
	assert.equal(answer.querySelector("img"), null);
	assert.ok(page.screen.getByRole("button", { name: "Copy answer" }));
	await page.user.type(page.screen.getByLabelText("Message Antigravity"), "Go on{Enter}");
	await waitFor(() => assert.deepEqual(calls, [["prompt", "Go on"]]));
	await page.user.selectOptions(page.screen.getByLabelText("Model"), "carbon");
	await waitFor(() => assert.deepEqual(calls.at(-1), ["configure", { id: "model", value: "carbon" }]));
	assert.deepEqual(page.errors, []);
});

it("shows a question whole and answers it; without Approve there is no answer to give", async () => {
	conversation.set(ASKING);
	await page.screen.findByText("rm -rf build");
	await page.user.click(page.screen.getByRole("button", { name: "Deny" }));
	await waitFor(() => assert.deepEqual(calls, [["answer", { permission: "1", option: "deny" }]]));
	page.behavior.setTicks(thing, ["read"]);
	await waitFor(() => assert.ok(page.screen.queryByRole("button", { name: "Allow" }) === null));
	assert.equal((await page.screen.findByText("rm -rf build")).textContent, "rm -rf build");
	assert.deepEqual(page.errors, []);
});
