// The question's card: the service's own answers as buttons, one press each, and what stays once one is given.
// roam-test: server test/page-server.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import type { ApprovalAnswer } from "../requests.ts";
import { QuestionForm } from "../web/question-form.tsx";

const params = (values: string[], names: string[]) => ({
	mode: "form",
	message: "**Hello** ![x](https://tracker.example/p.png)",
	requestedSchema: {
		type: "object",
		properties: { approval_choice: { type: "string", title: "Allow Pi?", enum: values, enumNames: names } },
	},
});

async function show(input: unknown, more: object = {}) {
	const page = await componentPage({ as: "editor" });
	const given: ApprovalAnswer[] = [];
	let declined = 0;
	const props = {
		input: { service: "gmail", tool: "get_thread", params: input },
		canAnswer: true,
		pending: false,
		failed: false,
		answer: async (value: ApprovalAnswer) => void given.push(value),
		decline: async () => void declined++,
		status: "open",
		...more,
	};
	page.render(<QuestionForm {...(props as unknown as Parameters<typeof QuestionForm>[0])} />);
	return { page, given, declined: () => declined };
}

const LASTING = params(
	["ALLOW_ONCE", "ALLOW_TOOL_ALWAYS", "DENY_ONCE", "DENY_ALWAYS"],
	["Allow once", "Always this tool", "Don't allow", "Never this tool"],
);

it("shows every answer as a button of one press, and loads no picture", async () => {
	const { given, page } = await show(LASTING);
	await page.screen.findByRole("button", { name: "Allow once" });
	const names = page.screen.getAllByRole("button").map(({ textContent }) => textContent);
	assert.deepEqual(names, ["Don't allow", "Allow once", "Always this tool", "Never this tool"]);
	for (const name of names) await page.user.click(page.screen.getByRole("button", { name: name ?? "" }));
	await waitFor(() =>
		assert.deepEqual(
			given.map(({ choice }) => choice),
			["DENY_ONCE", "ALLOW_ONCE", "ALLOW_TOOL_ALWAYS", "DENY_ALWAYS"],
		),
	);
	assert.ok(document.querySelector('img[src*="tracker.example"]') === null);
});

it("declines when only a lasting no is offered: that one has a button of its own", async () => {
	const { declined, given, page } = await show(params(["ALLOW_ONCE", "DENY_ALWAYS"], ["Yes", "Never this tool"]));
	await page.user.click(await page.screen.findByRole("button", { name: "Don't allow" }));
	await waitFor(() => assert.equal(declined(), 1));
	assert.deepEqual(given, []);
	page.screen.getByRole("button", { name: "Never this tool" });
});

for (const [choice, words] of [
	["ALLOW_ONCE", "Answer: Allow once"],
	["ALLOW_TOOL_ALWAYS", "Answer: Always this tool"],
	["DENY_ONCE", "Answer: Don't allow"],
] as const)
	it(`keeps the question and says what was chosen: ${choice}`, async () => {
		const { page } = await show(LASTING, { canAnswer: false, mine: { choice }, status: "resolved" });
		await page.screen.findByText(words);
		page.screen.getByText("Hello");
		assert.equal(page.screen.queryAllByRole("button").length, 0);
	});

it("folds a long question once answered", async () => {
	const long = { ...LASTING, message: "word ".repeat(200) };
	const { page } = await show(long, { canAnswer: false, mine: { choice: "ALLOW_ONCE" }, status: "resolved" });
	await page.user.click(await page.screen.findByRole("button", { name: "Show all" }));
	await page.screen.findByRole("button", { name: "Show less", expanded: true });
});

it("offers only a no for a question it can't show", async () => {
	const { declined, page } = await show({ mode: "form", requestedSchema: { properties: { a: {}, b: {} } } });
	assert.equal((await page.screen.findAllByRole("button")).length, 1);
	await page.user.click(page.screen.getByRole("button", { name: "Don't allow" }));
	await waitFor(() => assert.equal(declined(), 1));
});

it("says where a link in the question goes, and shows characters nobody would see", async () => {
	const message = "Read [mail.google.com](https://evil.example/x) from ab\u202ecd?";
	const names = ["Allow\u200b once", "Always this\u202e tool"];
	const { page } = await show({ ...params(["YES", "TOOL_ALWAYS"], names), message });
	await page.screen.findByText(/https:\/\/evil\.example\/x/);
	page.screen.getByText(/ab⟨U\+202E⟩cd/);
	page.screen.getByRole("button", { name: "Allow⟨U+200B⟩ once" });
	page.screen.getByRole("button", { name: "Always this⟨U+202E⟩ tool" });
});
