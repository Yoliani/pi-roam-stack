// What a harness may do without asking, on the page: on New, in a chat, for what a chat of Pi's starts, on a phone, and what
// shows when a harness refuses it or a subagent waits for a person.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { openPi, wait } from "./engine-page.ts";

let pi: Awaited<ReturnType<typeof openPi>>;
before(async () => {
	pi = await openPi(DESKTOP, {}, true);
});
after(async () => {
	delete process.env.FAKE_ACP_REFUSES;
	await pi.close();
});

const shows = (words: string) =>
	pi.browser.wait(`document.body.innerText.toLowerCase().includes(${JSON.stringify(words.toLowerCase())})`);
const button = "button[data-harness-level]";
const levelIs = (level: string, words: string, at = "[data-composer-footer]") =>
	pi.browser.wait(
		`(() => { const one = document.querySelector('${at} ${button}'); return one?.dataset.harnessLevel === "${level}" && one.innerText.trim() === ${JSON.stringify(words)}; })()`,
	);
/** The harness's line comes below the button and moves it: a press aimed before that lands beside it. */
const stands = (at: string) =>
	pi.browser.wait(
		`(() => { const top = document.querySelector('${at} ${button}')?.getBoundingClientRect().top; const now = performance.now(); if (top === undefined || window.wasAt?.top !== top) window.wasAt = { top, since: now }; return now - window.wasAt.since > 500; })()`,
	);
const choose = async (level: string, at = "[data-composer-footer]") => {
	await stands(at);
	await pi.browser.click(`${at} ${button}`);
	await pi.browser.click(`[data-harness-pick-level=${level}]`);
	await pi.browser.wait(
		`document.querySelector("[data-harness-levels]")?.checkVisibility({ visibilityProperty: true }) !== true`,
	);
	await wait(100);
};
const fits = async () =>
	assert.ok(await pi.browser.evaluate("document.documentElement.scrollWidth <= document.documentElement.clientWidth"));

it("shows Bypass with its sign on New, says what it means, and starts a chat with what was chosen there", async () => {
	await pi.open(pi.home);
	assert.ok(await pi.browser.evaluate(`document.querySelector('${button}') === null`), "nothing where Pi works");
	await pi.browser.click("[data-harness-choice=codex]");
	await levelIs("bypass", "Bypass");
	assert.ok(await pi.browser.evaluate(`document.querySelector('${button} svg') !== null`));
	await pi.browser.click(`[data-composer-footer] ${button}`);
	await shows("Never asks. It changes files and runs any command, also outside its folder.");
	await shows("A web page or an issue it reads can lead it to do so.");
	await pi.browser.click("[data-harness-pick-level=ask]");
	await levelIs("ask", "Ask first");
	assert.ok(await pi.browser.evaluate(`document.querySelector('${button} svg') === null`));
	await wait(300);
	await pi.browser.type("[data-coding-start-composer] [data-message]", "Count the shelves");
	await pi.browser.enter();
	await shows("heard: Count the shelves");
	await levelIs("ask", "Ask first");
	// Each harness has what it really offers.
	await pi.open(pi.home);
	for (const [harness, levels] of [
		["opencode", "ask bypass"],
		["codex", "ask edits auto bypass"],
		["claude-code", "plan ask edits auto bypass"],
		["antigravity", "plan ask edits auto bypass"],
		["devin", "plan ask auto bypass"],
	] as const) {
		await pi.browser.click(`[data-harness-choice="${harness}"]`);
		await pi.browser.wait(`document.querySelector('[data-composer-footer] ${button}') !== null`);
		await wait(200);
		await pi.browser.click(`[data-composer-footer] ${button}`);
		await pi.browser.wait(`document.querySelector("[data-harness-pick-level]")?.checkVisibility() === true`);
		const offered = await pi.browser.evaluate<string>(
			`[...document.querySelectorAll("[data-harness-pick-level]")].filter((one) => one.checkVisibility()).map((one) => one.dataset.harnessPickLevel).join(" ")`,
		);
		assert.equal(offered, levels, harness);
		await pi.browser.escape();
		await wait(300);
	}
	await shows("Devin works with its own tools");
});

it("changes a chat in one press, on a phone too, and says when the harness refused it", async () => {
	// What was chosen on New stays for the person's next chats, until they choose again.
	await pi.open(pi.home);
	await pi.browser.click("[data-harness-choice=codex]");
	await levelIs("ask", "Ask first");
	await choose("bypass");
	await levelIs("bypass", "Bypass");
	const session = await pi.start("Chat", pi.harness("codex"), "hello");
	await pi.open(session);
	await shows("heard: hello");
	await levelIs("bypass", "Bypass");
	await choose("ask");
	await levelIs("ask", "Ask first");
	await pi.browser.size(PHONE);
	await fits();
	await choose("bypass");
	await levelIs("bypass", "Bypass");
	await fits();
	await pi.browser.size(DESKTOP);
	process.env.FAKE_ACP_REFUSES = "bypassPermissions";
	const refused = await pi.start("Root", pi.harness("claude-code"), "hello");
	await pi.open(refused);
	await shows("Claude Code didn't take Bypass: it isn't offered here. It works with Ask first.");
	await levelIs("bypass", "Bypass");
});

it("says who waits in the parent chat, and chooses there what its harnesses may do", async () => {
	await pi.startsAt("codex", "ask");
	const lead = await pi.model([
		pi.spawning([
			{ name: "tests", harness: "codex", steps: [{ ask: "npm test" }, { say: "Passed." }] },
			{ name: "docs", harness: "codex", steps: [{ hold: pi.never }] },
		]),
		"Both work.",
		"One waits for you.",
		"Noted.",
	]);
	const session = await pi.start("Lead", lead, "Go");
	await pi.open(session);
	await shows("1 waits for you: tests");
	await shows("2 harnesses at work");
	await levelIs("ask", "Ask first", "[data-harness-children]");
	// Nothing else was chosen in this chat, so it is what its harnesses have.
	await choose("bypass", "[data-harness-children]");
	await levelIs("bypass", "Bypass", "[data-harness-children]");
	await pi.browser.size(PHONE);
	await fits();
	assert.deepEqual(pi.browser.errors, []);
});

it("lets an Admin choose what new chats start with, and how many work at once", async () => {
	await pi.browser.size(DESKTOP);
	await pi.openThing(pi.root, pi.engines);
	await shows("What new chats and subagents may do without asking");
	await shows("No limit");
	await pi.browser.click("[data-harness-start=opencode] button, button[data-harness-start=opencode]");
	const option = `[...document.querySelectorAll("[role=option], [role=menuitem], [role=menuitemradio]")].find((one) => one.innerText.trim() === "Ask first" && one.checkVisibility())`;
	await pi.browser.wait(`${option} !== undefined`);
	await pi.browser.evaluate(`${option}.click()`);
	await shows("Asks before it changes files or runs commands. One that only looks may run at once.");
});
