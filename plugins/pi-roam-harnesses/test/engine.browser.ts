// The harnesses as models in the whole app in a real Chromium: a full page, as the sidebar, the transcript, the Inbox and
// the settings of a place each draw a part. `npm run test:page` runs it with the component tests.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { openPi, wait } from "./engine-page.ts";

let pi: Awaited<ReturnType<typeof openPi>>;
before(async () => {
	pi = await openPi({ ...DESKTOP, width: 1440 });
});
after(() => pi.close());

const text = () => pi.browser.evaluate<string>("document.body.innerText");
const shows = async (words: string) => {
	const until = Date.now() + 30_000;
	while (!(await text()).includes(words)) {
		if (Date.now() > until) throw new Error(`"${words}" doesn't show in:\n${await text()}`);
		await wait(50);
	}
};
const press = (words: string) =>
	pi.browser.evaluate(
		`[...document.querySelectorAll("button, a, [role=option], [role=menuitem]")].findLast((one) => one.innerText.trim() === ${JSON.stringify(words)}).click()`,
	);

it("shows a harness's steps by what they did, never by our tool's name", async () => {
	const step = (title: string, output: string) => ({ tool: { title, input: { command: title }, output } });
	const diff = { path: "src/cart.ts", oldText: "const old = 1;", newText: "const fresh = 2;" };
	const steps = [
		{ say: "I look first." },
		step("npm test", "8 passed"),
		{ tool: { title: "Edit src/cart.ts", kind: "edit", input: { file: "src/cart.ts" }, output: "", diff } },
		{ say: "All done." },
	];
	const session = await pi.start("Tidy the cart", pi.harness("claude-code"), `script:${JSON.stringify(steps)}`);
	await pi.open(session);
	await shows("All done.");
	await shows("Worked");
	await shows("2 steps");
	await pi.browser.evaluate(
		`[...document.querySelectorAll("button")].find((one) => one.innerText.includes("Worked")).click()`,
	);
	await shows("Ran npm test");
	await shows("8 passed");
	await shows("Edit src/cart.ts");
	assert.ok(!(await text()).includes("harness__step"));
});

it("asks under the step and takes the answer there", async () => {
	const steps = [{ ask: "npm publish", always: true }, { say: "Published." }];
	const session = await pi.start("Publish", pi.harness("codex"), `script:${JSON.stringify(steps)}`);
	await pi.open(session);
	await pi.browser.wait(`document.querySelector("[data-harness-asks]")?.innerText === "npm publish"`);
	assert.ok(!(await text()).includes("Always allow"));
	assert.ok(!(await text()).includes("harness__step"));
	await pi.browser.click("[data-harness-option=allow]");
	await shows("Published.");
});

it("lets an Admin change how a harness starts, and says that OpenCode then asks nothing", async () => {
	await pi.openThing(pi.root, pi.engines);
	await shows("OpenCode asks before it changes files or runs commands.");
	await pi.browser.click("[data-harness-start=opencode] button, button[data-harness-start=opencode]");
	await shows("By its own settings");
	await press("By its own settings");
	await shows("OpenCode then asks nothing");
});
