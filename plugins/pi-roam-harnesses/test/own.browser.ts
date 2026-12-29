// A harness's own subagents on the page: their chip beside Pi's in one line, the list, one opened live and after a reload,
// and stopped there. Nothing is drawn or asked for of those nobody opened.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { openPi, wait } from "./engine-page.ts";

let pi: Awaited<ReturnType<typeof openPi>>;
before(async () => {
	process.env.FAKE_ACP_STEERS = "yes";
	pi = await openPi({ ...DESKTOP, width: 1440 });
});
after(async () => {
	delete process.env.FAKE_ACP_STEERS;
	await pi.close();
});

const text = () => pi.browser.evaluate<string>("document.body.innerText");
const shows = async (words: string) => {
	const until = Date.now() + 30_000;
	while (!(await text()).includes(words)) {
		if (Date.now() > until) throw new Error(`"${words}" doesn't show in:\n${await text()}`);
		await wait(50);
	}
};
const PILL = "[data-harness-own-pill]";
const PIS = "[data-subagents-summary]";
/** Whether both chips stand in one line, whole and apart. */
const apart = () =>
	pi.browser.evaluate<boolean>(`(() => {
		const [own, pis] = ["${PILL}", "${PIS}"].map((one) => document.querySelector(one).getBoundingClientRect());
		return own.left >= pis.right + 4 && Math.abs(own.top - pis.top) < 3 && own.right <= innerWidth;
	})()`);

it("lists them beside Pi's, and opens one with what it did, live, after a reload, and stops it", async () => {
	const slow = {
		name: "slow one",
		about: "Explore",
		task: "Look slowly.",
		steps: [{ tool: { title: "Read a.ts", output: "seen" } }, { hold: pi.never }],
	};
	const steps = [
		{
			lead: {
				name: "delegate",
				arguments: { name: "docs", task: `script:${JSON.stringify([{ hold: pi.never }])}`, model: "codex" },
			},
		},
		{ owns: [slow, { name: "quick one", task: "x", steps: [{ say: "Quickly done." }] }] },
	];
	const session = await pi.start("Own", pi.harness("claude-code"), `script:${JSON.stringify(steps)}`);
	await pi.open(session);
	await shows("Claude Code");
	await pi.browser.wait(`document.querySelector("${PILL}")?.innerText.includes("1 running")`);
	await pi.browser.wait(`document.querySelector("${PIS}") !== null`);
	assert.ok(await apart());
	// Their steps are in nobody's chat but their own.
	assert.ok(await pi.browser.evaluate(`document.querySelector("[data-harness-tool]") === null`));
	await pi.browser.click(PILL);
	await shows("Claude Code's own subagents");
	await shows("quick one");
	await pi.browser.click("[data-harness-own-row=a1] button");
	const read = `document.querySelector("[data-harness-own-pane=a1] [data-harness-tool]")?.innerText.includes("Read a.ts")`;
	await pi.browser.wait(read);
	await shows("Claude Code leads it: write to Claude Code in the chat.");
	const pane = "[data-harness-own-pane=a1]";
	assert.ok(await pi.browser.evaluate(`document.querySelector("${pane} [data-composer]") === null`));
	await pi.browser.size(PHONE);
	await pi.open(session);
	await pi.browser.wait(`document.querySelector("${PILL}") !== null && document.querySelector("${PIS}") !== null`);
	await wait(500);
	assert.ok(await apart());
	assert.ok(
		await pi.browser.evaluate(
			`(() => { const words = document.querySelector("${PILL} img, ${PILL} svg[data-harness-logo]").parentElement.parentElement; return words.scrollWidth <= words.clientWidth + 1; })()`,
		),
	);
	await pi.browser.size({ ...DESKTOP, width: 1440 });
	await pi.browser.click(PILL);
	await pi.browser.click("[data-harness-own-row=a1] button");
	await pi.browser.wait(read);
	await pi.browser.evaluate("location.reload()");
	await wait(1_000);
	await pi.browser.wait(read);
	await pi.browser.click("[data-harness-own-stop]");
	await shows("Stopped.");
	assert.ok(await pi.browser.evaluate(`document.querySelector("[data-harness-own-stop]") === null`));
	assert.deepEqual(pi.browser.errors, []);
});

it("shows them alone where Pi has none, opens one from the chat's card, and fits a phone", async () => {
	const steps = [
		{
			owns: Array.from({ length: 12 }, (_, n) => ({
				name: `helper ${n}`,
				task: "x",
				steps: [{ say: `I am ${n}.` }],
			})),
		},
		{ say: "Done." },
	];
	const session = await pi.start("Alone", pi.harness("codex"), `script:${JSON.stringify(steps)}`);
	await pi.browser.size(PHONE);
	await pi.open(session);
	await shows("Done.");
	await pi.browser.wait(`document.querySelector("${PILL}")?.checkVisibility() === true`);
	assert.ok(await pi.browser.evaluate(`document.querySelector("${PIS}") === null`));
	await pi.browser.click(PILL);
	await pi.browser.wait(`document.querySelectorAll("[data-harness-own-row]").length === 12`);
	assert.ok(await pi.browser.evaluate(`document.querySelector("[data-harness-own-filter]") !== null`));
	await pi.browser.escape();
	await pi.browser.click("[data-harness-own-card=a12] button");
	await shows("I am 11.");
	assert.ok(await pi.browser.evaluate("document.documentElement.scrollWidth <= innerWidth"));
	assert.deepEqual(pi.browser.errors, []);
});
