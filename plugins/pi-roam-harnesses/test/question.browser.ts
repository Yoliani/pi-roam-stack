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
				await pi.browser.evaluate(
					`new Promise((done) => { const more = document.createElement("div"); more.style.height = "${by}px"; document.querySelector("[data-harness-now]").after(more); requestAnimationFrame(() => requestAnimationFrame(done)); })`,
				);
				const under = `document.elementFromPoint(${at.x}, ${at.y})?.closest("button")?.dataset.harnessOption`;
				assert.equal(await pi.browser.evaluate(under), "allow", "the yes is under the finger now");
				for (const type of ["mousePressed", "mouseReleased"])
					await pi.browser.call("Input.dispatchMouseEvent", {
						type,
						...at,
						button: "left",
						buttons: 1,
						clickCount: 1,
					});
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
