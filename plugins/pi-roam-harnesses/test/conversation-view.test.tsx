// The conversation's view on page stand-ins: a person sends, approves, and picks a model; a reader only reads.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { type Conversation, ConversationKind, ConversationView } from "../contract.ts";
import harnessesWeb from "../web.tsx";

const pi = ids.workspace("pi");
const thing = ids.thing("c1", ConversationKind);

const IDLE: Conversation = {
	harness: "opencode",
	machine: "",
	folder: "/work",
	status: "idle",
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
			facets: [{ name: "harnesses", facet: harnessesWeb }],
			address: `/w/${pi}/t/${thing}?view=${ConversationView}`,
		},
		context,
	);
	page.render(<Page />);
});
afterEach(() => page.close(context));

it("draws answers as Markdown (raw HTML as text), its calls as the transcript's rows, and sends with Enter", async () => {
	const answer = await waitFor(() => {
		const found = document.querySelector("[data-harness-answer]");
		assert.ok(found);
		return found;
	});
	assert.equal(answer.querySelector("strong")?.textContent, "world");
	assert.ok(answer.textContent?.includes("<img src=x onerror=alert(1)>"));
	assert.equal(answer.querySelector("img"), null);
	await page.screen.findByText("OpenCode · /work");
	assert.equal(page.screen.getByRole("img", { name: "OpenCode" }).getAttribute("data-harness-logo"), "opencode");
	// A tool call is a line that opens its input and output; version 1's statuses read as ours.
	assert.equal(document.querySelector("[data-harness-call=c1]")?.getAttribute("data-harness-tool"), "done");
	assert.equal(document.querySelector("[data-harness-call=c2]")?.getAttribute("data-harness-tool"), "error");
	await page.user.click(page.screen.getByText("Read file"));
	await page.screen.findByText('{"path":"a.txt"}');
	await page.user.click(page.screen.getByText("Thinking"));
	await page.screen.findByText("hm");
	await page.user.click(page.screen.getByLabelText("Message OpenCode"));
	await page.user.keyboard("Go on{Enter}");
	await waitFor(() => assert.deepEqual(calls, [["prompt", "Go on"]]));
	await page.user.click(page.screen.getByRole("combobox", { name: "Model" }));
	await page.user.click(await page.screen.findByRole("option", { name: "Carbon" }));
	await waitFor(() => assert.deepEqual(calls.at(-1), ["configure", { id: "model", value: "carbon" }]));
	assert.deepEqual(page.errors, []);
});

it("reads its settings as text without Approve", async () => {
	await page.screen.findByRole("combobox", { name: "Model" });
	page.behavior.setTicks(thing, ["read", "write"]);
	await waitFor(() => assert.ok(page.screen.queryByRole("combobox", { name: "Model" }) === null));
	assert.equal(document.querySelector("[data-harness-setting=model]")?.textContent, "Neon");
	assert.ok(page.screen.getByLabelText("Message OpenCode"));
});

it("says to a screen reader that it waits, from a region that was there before", async () => {
	conversation.set({ ...IDLE, status: "working" });
	const region = await waitFor(() => {
		const found = document.querySelector("[data-harness-status=working] [aria-live=polite]");
		assert.ok(found);
		return found;
	});
	conversation.set(ASKING);
	await waitFor(() => assert.equal(region.textContent, "Waiting for your answer"));
	assert.ok(region.isConnected);
});

it("shows a call cut with its turn as stopped, not failed", async () => {
	conversation.set({
		...IDLE,
		entries: [{ kind: "tool", call: "c3", title: "Sleep", status: "cancelled", output: "" }],
	});
	await page.screen.findByText("Sleep");
	const row = document.querySelector("[data-harness-call=c3]");
	assert.match(row?.textContent ?? "", /Stopped/);
	assert.doesNotMatch(row?.textContent ?? "", /Failed/);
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
