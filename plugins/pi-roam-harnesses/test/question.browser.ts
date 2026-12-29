// The answers to a harness's question on the page: the chat moves for a moment after it opens, and a press aimed at one answer
// must never give another.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { openPi, wait } from "./engine-page.ts";

let pi: Awaited<ReturnType<typeof openPi>>;
before(async () => {
	pi = await openPi(DESKTOP);
});
after(() => pi.close());

// As long names stand on a phone: one below the other, the no above the yes.
const options = [
	{ optionId: "deny", name: "No, and tell it to do something else", kind: "reject_once" },
	{ optionId: "allow", name: "Yes, run this command only this once", kind: "allow_once" },
];
const DENY = "[data-harness-option=deny]";
/** Notes in each frame where the answers stand and whether a press on them counts. */
const WATCH = `window.frames_ = []; const look = () => {
	const deny = document.querySelector("${DENY}");
	if (deny !== null) window.frames_.push([performance.now(), Math.round(deny.getBoundingClientRect().top), deny.closest("[data-harness-moves]") === null]);
	requestAnimationFrame(look); }; requestAnimationFrame(look);`;
/**
 * Moves the chat up by `by` and presses at `at` in the first frame in which what `finds` says lies there: in the page itself, as
 * a press from outside may come late on a busy machine. Answers what was pressed.
 */
const pressMoved = (by: number, at: { x: number; y: number }, finds: string) =>
	pi.browser.evaluate<string>(`new Promise((done, failed) => {
		document.querySelector("[data-harness-now]").style.paddingBottom = "${by}px";
		const until = performance.now() + 5000;
		const look = () => {
			const under = document.elementFromPoint(${at.x}, ${at.y})?.closest("${finds}");
			if (under == null) return performance.now() > until ? failed(new Error("it never came there")) : requestAnimationFrame(look);
			const init = { bubbles: true, cancelable: true, detail: 1, clientX: ${at.x}, clientY: ${at.y} };
			under.dispatchEvent(new PointerEvent("pointerdown", init));
			under.dispatchEvent(new MouseEvent("click", init));
			done(under.outerHTML);
		};
		requestAnimationFrame(look);
	})`);
const said = () => pi.browser.evaluate<string>("document.body.innerText");

it("takes no press on an answer that just moved, and shows none in another's place", async () => {
	await pi.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: WATCH });
	const long = Array.from({ length: 40 }, (_, n) => `Line ${n}.`).join("\n\n");
	for (const [name, size] of [
		["phone", PHONE],
		["desktop", DESKTOP],
	] as const)
		for (const before of ["", long]) {
			await pi.browser.size(size);
			const title = `${name} ${before === "" ? "short" : "long"}`;
			await pi.plan(title, [
				...(before === "" ? [] : [{ say: before }]),
				{ ask: "npm test", options },
				{ say: " Over." },
			]);
			await pi.open(await pi.start(title, pi.harness("devin"), title));
			await pi.browser.wait(`document.querySelector("${DENY}") !== null`);
			await wait(2_000);
			const frames = await pi.browser.evaluate<[number, number, boolean][]>("window.frames_");
			assert.ok(frames.at(-1)![2], "it can be pressed in the end");
			for (const [at, top, counts] of frames)
				if (counts)
					for (const [earlier, was] of frames)
						assert.ok(earlier > at || at - earlier > 300 || was === top, `${title}: moved from ${was} to ${top}`);
			// It moves again, by just so much that the yes comes to where the no was: a press there answers nothing.
			if (name === "phone" && before === long) {
				const deny = await pi.browser.box(DENY);
				const by = (await pi.browser.box("[data-harness-option=allow]")).y - deny.y;
				const at = { x: deny.x + 20, y: deny.y + deny.height / 2 };
				await pressMoved(by, at, "[data-harness-option=allow]");
				await wait(500);
				assert.ok(!(await said()).includes("Over."), "nothing was answered");
			}
			await pi.browser.wait(`document.querySelector("[data-harness-moves]") === null`);
			await pi.browser.click(DENY);
			await pi.browser.wait(`document.body.innerText.includes("Over.")`);
			// The no was given, not the yes.
			assert.match(await said(), /1 failed/);
		}
});

it("takes no press on a field of a form that just moved", async () => {
	const names = ["one", "two"].map((value) => ({ const: value, title: `Way ${value}` }));
	const fields = {
		type: "object",
		required: ["way"],
		properties: { way: { type: "string", title: "Which way?", oneOf: names } },
	};
	const long = Array.from({ length: 40 }, (_, n) => `Line ${n}.`).join("\n\n");
	await pi.browser.size(PHONE);
	await pi.plan("Ask with fields", [{ say: long }, { fields, message: "Which way?" }, { say: " Over." }]);
	await pi.open(await pi.start("Form", pi.harness("devin"), "Ask with fields"));
	await pi.browser.wait(`document.querySelector("[data-harness-now]") !== null`);
	const still = () =>
		pi.browser.wait(`document.querySelector("[data-harness-fields]:not([data-harness-moves])") !== null`);
	await still();
	const way = (value: string) => `[data-harness-fields] input[value=${value}]`;
	const first = await pi.browser.box(way("one"));
	const by = (await pi.browser.box(way("two"))).y - first.y;
	const at = { x: first.x + first.width / 2, y: first.y + first.height / 2 };
	await pressMoved(by, at, "input[value=two]");
	await wait(300);
	assert.equal(await pi.browser.evaluate(`document.querySelector("${way("two")}").checked`), false);
	await still();
	await pi.browser.click(way("two"));
	assert.equal(await pi.browser.evaluate(`document.querySelector("${way("two")}").checked`), true);
	await still();
	await pi.browser.click("[data-harness-fields] [data-harness-send]");
	await pi.browser.wait(`document.body.innerText.includes("Over.")`);
});
