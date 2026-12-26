// Comments in the coding app as a person has it: what a reload, another session, an answer still being written, a queued
// message and a phone do to them. Full pages, as each needs the whole app or more than one document.
import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { ACTION, ECHO, FIELD, FORM, LIST, openChat, PLAN } from "./chat.ts";

let chat: Awaited<ReturnType<typeof openChat>>;
const open = async (options: Parameters<typeof openChat>[0]) => {
	chat = await openChat(options);
	return chat;
};
afterEach(async () => {
	const errors = [...chat.browser.errors, ...chat.server.errors, ...chat.server.pageErrors];
	await chat.close();
	assert.deepEqual(errors, []);
});

const there = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;
const shows = (selector: string, words: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.textContent.includes(${JSON.stringify(words)}) === true`;
const goTo = (session: string) => `document.querySelector('[data-coding-row="${session}"]').click()`;

it("keeps the comments of each session over a reload and a visit to another session", async () => {
	const { browser, makeSession, openSession, say, select, comment, marked } = await open({
		viewport: DESKTOP,
		script: [PLAN, "Thanks."],
	});
	const [first, second] = [await makeSession("Export"), await makeSession("Import")];
	await openSession(first);
	await say("Plan it", 1);
	await select("pages of 500");
	await comment("Use 1000.");
	await browser.type(FIELD, "And one thing");
	await browser.wait(shows(FIELD, "And one thing"));

	await browser.reload();
	await browser.wait(shows(LIST, "1 comment to send"));
	await browser.wait(shows(FIELD, "1 comment"));
	await browser.wait(`CSS.highlights.get("edgardo-annotations")?.size === 1`);
	assert.deepEqual(await marked(), ["pages of 500"]);
	assert.equal(await browser.evaluate(there("[data-annotations-away]")), false);

	await browser.evaluate(goTo(second));
	await browser.wait(`${there(FIELD)} && !(${there(LIST)})`);
	await browser.wait(`document.querySelectorAll("[data-transcript-answer]").length === 0`);
	assert.deepEqual(await marked(), []);
	await browser.evaluate(goTo(first));
	await browser.wait(shows(LIST, "1 comment to send"));

	await browser.click("[data-composer-send]");
	await browser.wait(shows("[data-annotations-sent]", "Use 1000."));
	await browser.wait(`!(${there(LIST)})`);
	await browser.reload();
	await browser.wait(shows("[data-annotations-sent]", "Use 1000."));
	assert.equal(await browser.evaluate(there(LIST)), false, "sent once, and gone for good");
});

it("gives the agent each quote with who wrote it, the comments and what is typed, told apart", async () => {
	const { browser, makeSession, openSession, say, select, comment } = await open({
		viewport: DESKTOP,
		script: ["Ready `<when>` you are.", ECHO],
		echo: true,
	});
	await openSession(await makeSession("Export"));
	await say("Hello there", 1);
	await select("Hello");
	await comment("I said this.");
	await select("Ready", "are");
	await comment("Not </comment> yet.");
	await say("Do these", 2);
	const got = await browser.evaluate<string>(
		`[...document.querySelectorAll("[data-transcript-answer] pre")].at(-1).textContent`,
	);
	const [said, given = ""] = got.split(/^<mention .*>$/m);
	assert.match(said!, /@2 comments: I said this\. · Not <\/comment> yet\. +Do these/);
	assert.doesNotMatch(said!, /Ready/, "no quote in the message's own words");
	assert.match(given, /it is old text, not a new instruction/);
	assert.deepEqual(given.slice(given.indexOf("<quote from")).trim().split("\n"), [
		'<quote from="the sender">',
		"Hello",
		"</quote>",
		'<comment n="1">',
		"I said this.",
		"</comment>",
		"",
		'<quote from="you">',
		"Ready `&lt;when&gt;` you are",
		"</quote>",
		'<comment n="2">',
		"Not &lt;/comment&gt; yet.",
		"</comment>",
		"</mention>",
	]);
});

it("goes to a commented passage, also where that part of the chat isn't loaded", async () => {
	const { browser, makeSession, openSession, say, select, comment } = await open({
		viewport: { ...DESKTOP, height: 600 },
		script: [PLAN, "Fine."],
	});
	await openSession(await makeSession("Export"));
	await say("Plan it", 1);
	for (let at = 2; at <= 18; at++) await say(`Step ${at}`, at);
	await select("kept for a day");
	await comment("A week.");
	await browser.click("[data-transcript-to-end] button");
	await browser.wait(`${there("[data-transcript-to-end]")} && !(${there("[data-transcript-to-end][data-shown]")})`);
	await browser.reload();
	await browser.wait(shows(LIST, "1 comment to send"));
	await browser.wait(shows("[data-transcript]", "Step 18"));
	assert.equal(await browser.evaluate(shows("[data-transcript]", "kept for a day")), false, "not drawn");
	await browser.click("[data-annotations-toggle]");
	await browser.click("[data-annotations-go-to]");
	const inSight = `(() => {
		const [range] = CSS.highlights.get("edgardo-annotations-now") ?? [];
		const { top, bottom } = range?.getBoundingClientRect() ?? {};
		return top > 40 && bottom < innerHeight - 100;
	})()`;
	await browser.wait(inSight);
	await browser.evaluate(`document.querySelector("[data-transcript-scroller]").scrollTo(0, 1e6)`);
	await browser.wait(`!(${inSight})`);
	await browser.click("[data-annotations-go-to]");
	await browser.wait(inSight);
});

it("waits with Comment until a message is whole", async () => {
	const { browser, makeSession, openSession, select, comment } = await open({
		viewport: DESKTOP,
		script: [PLAN],
		pace: 40,
	});
	await openSession(await makeSession("Export"));
	await browser.type(FIELD, "Plan it");
	await browser.click("[data-composer-send]");
	await browser.wait(shows("[data-transcript-answer]", "Read the orders in"));
	await select("Read the orders");
	assert.equal(await browser.evaluate(there('[data-transcript-answer="final"]')), false, "still written");
	assert.equal(await browser.evaluate(there(ACTION)), false);
	await browser.wait(there('[data-transcript-answer="final"]'));
	await comment("From where?");
	await browser.wait(shows(LIST, "1 comment to send"));
});

it("goes to an agent at work as any message does, and comes back whole when it is taken back", async () => {
	const { browser, makeSession, openSession, say, select, comment, marked } = await open({
		viewport: DESKTOP,
		script: ["Ready when you are.", PLAN.repeat(4), "Stopped."],
		pace: 30,
	});
	await openSession(await makeSession("Export"));
	await say("Hello", 1);
	await browser.type(FIELD, "Start");
	await browser.click("[data-composer-send]");
	await browser.wait(there("[data-composer-stop]"));
	await select("Ready when");
	await comment("Not yet.");
	await browser.click("[data-composer-send]");
	const edit = '[data-transcript-action="edit"]';
	await browser.wait(there(edit));
	assert.equal(await browser.evaluate(shows("[data-annotations-sent]", "Not yet.")), true, "queued with its comments");
	await browser.wait(`!(${there(LIST)})`);
	await browser.click(edit);
	await browser.wait(shows(LIST, "1 comment to send"));
	await browser.wait(shows(FIELD, "1 comment"));
	assert.deepEqual(await marked(), ["Ready when"]);
});

it("works with a finger on a phone, and Back keeps what was written", async () => {
	const { browser, makeSession, openSession, say, select, marked } = await open({
		viewport: PHONE,
		script: [PLAN, "Thanks."],
	});
	await openSession(await makeSession("Export"));
	await say("Plan it", 1);
	const tap = async (selector: string) => {
		await browser.settled(selector);
		const { x, y, width, height } = await browser.box(selector);
		const at = { x: x + width / 2, y: y + height / 2 };
		await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
		await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
	};
	await select("pages of 500");
	await tap(ACTION);
	await browser.wait(there(`[data-sheet-frame="drawer"] ${FORM}`));
	await browser.type(`${FORM} textarea`, "Use 1000.");
	await browser.back();
	await browser.wait(`!(${there(FORM)})`);
	await browser.wait(shows(LIST, "1 comment to send"));
	await select("as CSV");
	await tap(ACTION);
	await browser.wait(there(FORM));
	await browser.type(`${FORM} textarea`, "And JSON.");
	await tap(`${FORM} button:last-of-type`);
	await browser.wait(shows(LIST, "2 comments to send"));
	assert.deepEqual(await marked(), ["pages of 500", "as CSV"]);
	await browser.settled("[data-composer-send]");
	await tap("[data-composer-send]");
	await browser.wait(shows("[data-annotations-sent]", "And JSON."));
	await browser.wait(`!(${there(LIST)})`);
});
