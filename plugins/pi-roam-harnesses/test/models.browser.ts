// A harness's model, effort and speed on the page before it ever worked: chosen on New, changed in the chat, on a phone too.
import assert from "node:assert/strict";
import { rm, writeFile } from "node:fs/promises";
import { after, before, it } from "node:test";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { modelOf, openPi, sessionsIn, wait } from "./engine-page.ts";

let pi: Awaited<ReturnType<typeof openPi>>;
before(async () => {
	process.env.FAKE_ACP_SPEEDS = "yes";
	pi = await openPi(DESKTOP, {}, true);
});
after(async () => {
	delete process.env.FAKE_ACP_SPEEDS;
	await pi.close();
});

const footer = "[data-composer-footer]";
const shows = (words: string) =>
	pi.browser.wait(`document.body.innerText.toLowerCase().includes(${JSON.stringify(words.toLowerCase())})`);
const isIn = (words: string, at = footer) =>
	pi.browser.wait(
		`document.querySelector(${JSON.stringify(at)})?.innerText.includes(${JSON.stringify(words)}) === true`,
	);
const speedIs = (speed: string) =>
	pi.browser.wait(
		`(document.querySelector("${footer} [data-harness-speed]")?.dataset.harnessSpeed ?? "none") === ${JSON.stringify(speed)}`,
	);
/** A list that was picked from is gone: a press while it closes would only close it. */
const closed = async (list: string) => {
	await pi.browser.wait(`document.querySelector("${list}")?.checkVisibility({ visibilityProperty: true }) !== true`);
	await wait(100);
};
const pickSpeed = async (speed: string) => {
	await pi.browser.click(`${footer} [data-harness-speed]`);
	await pi.browser.click(`[data-harness-pick-speed=${speed}]`);
	await speedIs(speed);
	await closed("[data-harness-speeds]");
};
const pickModel = async (words: string) => {
	await pi.browser.click(`${footer} [data-providers-model-trigger]`);
	await pi.browser.type("input[placeholder='Search models']", words);
	await pi.browser.enter();
	await isIn(words);
	await closed("[data-providers-models]");
};
const pickLevel = async (level: string) => {
	await pi.browser.click(`${footer} [data-providers-thinking]`);
	await pi.browser.click(`[data-providers-level=${level}]`);
	await isIn(level);
	await closed("[data-providers-levels]");
};

it("chooses model, effort and speed on New before the harness ever worked, and starts with them", async () => {
	await pi.open(pi.home);
	await pi.browser.click("[data-harness-choice=codex]");
	await isIn("Its default model");
	await shows("Its models, as of");
	await speedIs("none");
	await pi.browser.click(`${footer} [data-providers-model-trigger]`);
	await pi.browser.wait(`document.querySelector("[data-providers-model]") !== null`);
	const listed = await pi.browser.evaluate<string[]>(
		`[...document.querySelectorAll("[data-providers-model]")].map((one) => one.dataset.providersModel)`,
	);
	assert.deepEqual(listed.sort(), ["codex", "codex/big", "codex/small"], "each model once, without its speeds");
	await pi.browser.escape();
	await pickModel("Big-6");
	// The effort its maker starts it with, at its normal speed.
	await isIn("low");
	await speedIs("normal");
	await pi.browser.click(`${footer} [data-harness-speed]`);
	await shows("2x speed, increased usage");
	await pi.browser.click("[data-harness-pick-speed=fast]");
	await speedIs("fast");
	await closed("[data-harness-speeds]");
	await pickLevel("high");
	await speedIs("fast");
	const old = await sessionsIn(pi);
	await pi.browser.type("[data-coding-start-composer] [data-message]", "Count the shelves");
	await pi.browser.enter();
	await shows("heard: Count the shelves");
	const made = (await sessionsIn(pi)).find((one) => !old.includes(one))!;
	const chosen = await modelOf(pi, made);
	assert.deepEqual([String(chosen?.model), chosen?.thinking], ["codex/big+fast", "high"]);
});

it("changes them in the chat, and another model starts at its normal speed", async () => {
	const session = await pi.start("Chat", { ...pi.harness("codex/big+fast"), thinking: "high" as never }, "hello");
	await pi.open(session);
	await shows("heard: hello");
	await speedIs("fast");
	await isIn("high");
	await pickLevel("medium");
	assert.deepEqual(await modelOf(pi, session).then((now) => [String(now?.model), now?.thinking]), [
		"codex/big+fast",
		"medium",
	]);
	await pickModel("Small-6");
	await speedIs("none");
	await pickModel("Big-6");
	await speedIs("normal");
	await pickSpeed("fast");
	await pickSpeed("normal");
	assert.equal(String((await modelOf(pi, session))?.model), "codex/big");
	await pi.browser.size(PHONE);
	await pickSpeed("fast");
	assert.ok(await pi.browser.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth"));
	await pi.browser.size(DESKTOP);
});

it("says when a list can't be read, keeps the last one, and looks again", async () => {
	await writeFile(pi.listsAre("fails"), "");
	await pi.open(pi.home);
	await pi.browser.click("[data-harness-choice=codex]");
	await shows("Its models, as of");
	const again = () =>
		pi.browser.evaluate(
			`[...document.querySelectorAll("[data-harness-says] button")].find((one) => one.innerText.includes("Look again")).click()`,
		);
	await again();
	await shows("Codex didn't list its models just now. These are from");
	await pickModel("Big-6");
	await rm(pi.listsAre("fails"));
	await writeFile(pi.listsAre("more"), "");
	await again();
	await shows("Its models, as of");
	await pickModel("Newest-7");
	assert.deepEqual(pi.browser.errors, []);
});
