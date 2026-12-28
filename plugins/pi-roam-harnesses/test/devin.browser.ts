// Devin on the page: on New with what it does unasked, its models, and its questions with fields as a form.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { modelOf, openPi, sessionsIn } from "./engine-page.ts";

let pi: Awaited<ReturnType<typeof openPi>>;
before(async () => {
	pi = await openPi(DESKTOP);
});
after(() => pi.close());

const shows = (words: string) =>
	pi.browser.wait(`document.body.innerText.toLowerCase().includes(${JSON.stringify(words.toLowerCase())})`);
const fields = {
	type: "object",
	required: ["approach"],
	properties: {
		approach: {
			type: "string",
			title: "Which way?",
			oneOf: [
				{ const: "tabs", title: "Tabs" },
				{ const: "list", title: "One list" },
			],
		},
		tests: { type: "boolean", title: "Tests" },
		note: { type: "string", title: "Anything else?" },
	},
};

it("starts from New, says that it changes files unasked, and lists its models afterwards", async () => {
	await pi.open(pi.home);
	await pi.browser.click("[data-harness-choice=devin]");
	await shows(
		"Devin works with its own tools. It asks before it runs commands, but changes files in its folder without",
	);
	assert.ok(await pi.browser.evaluate(`document.querySelector("img[data-harness-logo=devin]").naturalWidth > 0`));
	await pi.browser.type("[data-coding-start-composer] [data-message]", "Count the shelves");
	await pi.browser.enter();
	await shows("heard: Count the shelves");
	assert.equal(String((await modelOf(pi, (await sessionsIn(pi))[0]!))?.model), "devin");
	await pi.browser.wait(`document.querySelector("[data-composer-footer]").innerText.includes("Its default model")`);
});

it("asks with a form that needs its answer, on a phone too, and gives it to the harness", async () => {
	await pi.browser.size(PHONE);
	await pi.plan("Build the page", [{ fields, message: "How shall I build it?" }, { say: " Built." }]);
	const session = await pi.start("Page", pi.harness("devin"), "Build the page");
	await pi.open(session);
	await shows("How shall I build it?");
	const send = "[data-harness-fields] [data-harness-send]";
	await pi.browser.wait(`document.querySelector("${send}")?.disabled === true`);
	// The chat scrolls to its end once the form is there: a press before that lands beside it.
	await pi.browser.wait(
		`(() => { const { top } = document.querySelector("${send}").getBoundingClientRect(); const was = window.wasAt; window.wasAt = top; return was === top; })()`,
	);
	await pi.browser.click(`[data-harness-fields] input[value="list"]`);
	await pi.browser.click(`[data-harness-fields] input[value="yes"]`);
	await pi.browser.type("[data-harness-fields] textarea", "Keep it short");
	assert.ok(await pi.browser.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth"));
	await pi.browser.click(send);
	await shows('"content":{"approach":"list","tests":true,"note":"Keep it short"}');
	await shows("Built.");
	assert.deepEqual(pi.browser.errors, []);
});
