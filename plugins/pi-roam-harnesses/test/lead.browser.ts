// A harness that leads others, on the page: its agents show as Pi's own do, and the switch in the settings.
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

const shows = async (words: string) => {
	const until = Date.now() + 30_000;
	const text = () => pi.browser.evaluate<string>("document.body.innerText");
	while (!(await text()).includes(words)) {
		if (Date.now() > until) throw new Error(`"${words}" doesn't show in:\n${await text()}`);
		await wait(50);
	}
};

it("shows the agents a harness started as Pi's own, and its calls once", async () => {
	const task = `script:${JSON.stringify([{ say: "I read the docs." }, { hold: pi.never }])}`;
	const steps = [
		{ lead: { name: "delegate", arguments: { name: "docs", task, model: "claude-code" } } },
		{ say: "It is at work." },
	];
	const session = await pi.start("Lead", pi.harness("codex"), `script:${JSON.stringify(steps)}`);
	await pi.open(session);
	await shows("It is at work.");
	await shows("docs");
	await shows("1 harness at work");
	await shows("1 running");
	const text = await pi.browser.evaluate<string>("document.body.innerText");
	assert.ok(!text.includes("mcp__pi_agents"));
	// What its harnesses may do goes by the chat's own button, whose list says that Pi's agents don't.
	assert.equal(await pi.browser.evaluate(`document.querySelectorAll("button[data-harness-level]").length`), 1);
	// On a busy machine the line still moves as its last parts come.
	await wait(500);
	await pi.browser.settled("button[data-harness-level]");
	await pi.browser.click("button[data-harness-level]");
	await shows("This is what Codex itself may do. A Pi agent it starts works with Pi's tools and doesn't ask first.");
	await pi.browser.escape();
});

it("lets an Admin switch off that harnesses start others", async () => {
	await pi.browser.size(PHONE);
	await pi.openThing(pi.root, pi.engines);
	await shows("Harnesses may start other agents");
	const row = "[data-harness-leads]";
	const is = (value: string) =>
		pi.browser.wait(`document.querySelector("${row}")?.dataset.harnessLeads === "${value}"`);
	await is("on");
	await pi.browser.evaluate(
		`(document.querySelector("${row} [role=switch], ${row} input, ${row} button") ?? document.querySelector("${row}")).click()`,
	);
	await is("off");
	assert.ok(await pi.browser.evaluate("document.documentElement.scrollWidth <= innerWidth"));
	assert.deepEqual(pi.browser.errors, []);
});
