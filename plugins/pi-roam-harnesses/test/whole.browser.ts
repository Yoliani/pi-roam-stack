// A session on a harness on the page: its own models in Pi's picker, on New and in a chat, its commands under "/", and the
// line of its mode, its limits and its plan.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { after, before, it } from "node:test";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { modelOf, openPi, sessionsIn } from "./engine-page.ts";

let pi: Awaited<ReturnType<typeof openPi>>;
before(async () => {
	process.env.FAKE_ACP_LIMITS = JSON.stringify({
		pools: [
			{
				poolId: "plan",
				label: "Plan usage",
				meters: [{ meterId: "five", label: "5-hour limit", usedPercent: 42, resetsAt: new Date(Date.now() + 9e6) }],
			},
		],
	});
	pi = await openPi(DESKTOP);
});
after(async () => {
	delete process.env.FAKE_ACP_LIMITS;
	await pi.close();
});

const shows = (words: string) =>
	pi.browser.wait(`document.body.innerText.toLowerCase().includes(${JSON.stringify(words.toLowerCase())})`);
const footer = "[data-composer-footer]";
const entries = [
	{ content: "Read the cart", priority: "medium", status: "completed" },
	{ content: "Fix the total", priority: "medium", status: "in_progress" },
];
const availableCommands = [
	{ name: "review", description: "Review the changes" },
	{ name: "init", description: "Look at the project" },
];

it("chooses a harness's own model on New, once the harness worked here", async () => {
	await pi.open(pi.home);
	await pi.browser.click("[data-harness-choice=claude-code]");
	// Not known yet: nothing to choose, and what Remote Control does is said.
	await shows("the chat may show in your Claude account");
	assert.ok(await pi.browser.evaluate(`document.querySelector("${footer} [data-providers-picker]") === null`));
	const session = await pi.start("First", pi.harness("claude-code"), "hello");
	await pi.open(session);
	await shows("heard: hello");

	await pi.open(pi.home);
	await pi.browser.click("[data-harness-choice=claude-code]");
	await pi.browser.wait(`document.querySelector("${footer}").innerText.includes("Its default model")`);
	await pi.browser.click(`${footer} button`);
	await shows("BIG");
	const listed = await pi.browser.evaluate<string>("document.body.innerText");
	assert.ok(!listed.includes("its own agent") && !listed.includes("faux"), "only its own models");
	// Its search alone: the picker's button is a combobox too, and a press there closes the list.
	await pi.browser.type("input[placeholder='Search models']", "big");
	await pi.browser.enter();
	await pi.browser.wait(`document.querySelector("${footer}").innerText.includes("BIG")`);
	await pi.browser.wait(`document.querySelector("[data-harness-choice=claude-code][aria-pressed=true]") !== null`);
	const old = await sessionsIn(pi);
	await pi.browser.type("[data-coding-start-composer] [data-message]", "Count the shelves");
	await pi.browser.enter();
	await shows("heard: Count the shelves");
	const made = (await sessionsIn(pi)).find((one) => !old.includes(one))!;
	const chosen = await modelOf(pi, made);
	assert.deepEqual([String(chosen?.model), chosen?.thinking], ["claude-code/big", "medium"]);
});

it("shows its limits, plan and mode, offers its commands, and says what a message does while it works", async () => {
	await pi.plan("Tidy the cart", [
		{ tell: { sessionUpdate: "available_commands_update", availableCommands } },
		{ tell: { sessionUpdate: "plan", entries } },
		{ say: "On it." },
		{ hold: pi.never },
	]);
	const session = await pi.start("Cart", pi.harness("antigravity"), "Tidy the cart");
	await pi.open(session);
	await shows("On it.");
	await shows("Antigravity takes no message while it works");
	await shows("Plan: 1 of 2 done");
	await pi.browser.click("[data-harness-plan] summary");
	await shows("Fix the total");
	await writeFile(pi.never, "");
	await shows("5-hour limit: 42% used");
	await pi.browser.wait(`document.querySelector("[data-harness-no-steer]") === null`);
	await shows("Mode: default");
	await pi.browser.type("[data-message]", "/rev");
	await shows("Review the changes");
	await pi.browser.enter();
	await pi.browser.wait(`document.querySelector("[data-message]").innerText.startsWith("/review")`);
	await pi.browser.type("[data-message]", "the total");
	await pi.browser.enter();
	await shows("heard: /review the total");
	await pi.browser.size(PHONE);
	assert.ok(await pi.browser.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth"));
	assert.deepEqual(pi.browser.errors, []);
});
