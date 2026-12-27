// The harnesses as models in the whole app in a real Chromium: a full page, as the sidebar, the transcript, the Inbox and
// the settings of a place each draw a part. `npm run test:page` runs it with the component tests.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { modelOf, openPi, sessionsIn, wait } from "./dbg-page.ts";

let pi: Awaited<ReturnType<typeof openPi>>;
before(async () => {
	// OpenCode isn't there.
	pi = await openPi({ ...DESKTOP, width: 1440 }, { opencode: "no-such-program acp" });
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

const choice = (id: string) => `[data-harness-choice="${id}"]`;
const pressed = () =>
	pi.browser.evaluate<string>(
		`document.querySelector("[data-harness-choice][aria-pressed=true]").dataset.harnessChoice`,
	);

it("lets New start on a harness, which gets the first message in an ordinary session", async () => {
	await pi.open(pi.home);
	await pi.browser.wait(`document.querySelector('${choice("codex")}') !== null`);
	assert.equal(await pressed(), "pi");
	// Pi's own models are chosen without the harnesses among them.
	await pi.browser.click(`[data-coding-start-composer] [data-composer-footer] button`);
	await shows("Everyday");
	assert.ok(!(await text()).includes("its own agent"));
	await pi.browser.escape();
	await pi.browser.wait(`document.querySelector('${choice("opencode")}').hasAttribute("data-missing")`);
	await pi.browser.click(choice("opencode"));
	await shows("OpenCode isn't installed on");
	await pi.browser.click(choice("codex"));
	await shows("asks before it changes files or runs commands");
	assert.equal(await pressed(), "codex");
	const before = await sessionsIn(pi);
	await pi.browser.type("[data-coding-start-composer] [data-message]", "Count the shelves");
	await pi.browser.enter();
	await shows("heard: Count the shelves");
	const made = (await sessionsIn(pi)).filter((one) => !before.includes(one));
	assert.equal(made.length, 1);
	assert.equal((await modelOf(pi, made[0]!))?.model, "codex");
	await pi.browser.wait(`document.querySelector("[data-harness-is=codex]") !== null`);
});

it("goes back to Pi's model when Pi is picked again on New", async () => {
	await pi.open(pi.home);
	await pi.browser.wait(`document.querySelector('${choice("claude-code")}') !== null`);
	const shown = () =>
		pi.browser.evaluate<string>(
			`document.querySelector("[data-coding-start-composer] [data-composer-footer]").innerText`,
		);
	const own = await shown();
	await pi.browser.click(choice("claude-code"));
	await pi.browser.wait(
		`!document.querySelector("[data-coding-start-composer] [data-composer-footer]").innerText.includes("faux")`,
	);
	await pi.browser.click(choice("pi"));
	await pi.browser.wait(
		`document.querySelector("[data-coding-start-composer] [data-composer-footer]").innerText.includes("faux")`,
	);
	assert.equal(await shown(), own);
});

it("goes on with a harness in a chat with history once told what that does, and back", async () => {
	const session = await pi.start("Switch", await pi.model(["I am Pi.", "Pi again."], "Switcher"), "Who are you?");
	await pi.open(session);
	await shows("I am Pi.");
	await pi.browser.click("[data-harness-button]");
	await pi.browser.click("[data-harness-pick=codex]");
	await shows("It is told the messages and answers of this chat");
	assert.notEqual((await modelOf(pi, session))?.model, "codex");
	await press("Go on with Codex");
	await pi.browser.wait(`document.querySelector("[data-harness-is=codex]") !== null`);
	await pi.browser.type("[data-message]", "And you?");
	await pi.browser.enter();
	await shows("Assistant: I am Pi.");
	await pi.browser.click("[data-harness-button]");
	await pi.browser.click("[data-harness-pick=pi]");
	await shows("It reads this whole chat, also what Codex said and did.");
	await press("Go on with Pi");
	await pi.browser.wait(`document.querySelector("[data-harness-is=pi]") !== null`);
	assert.equal((await modelOf(pi, session))?.model, "faux-1");
	assert.deepEqual(pi.browser.errors, []);
});

it("shots", async () => {
	const d = process.env.LOOK!;
	await pi.open(pi.home); await wait(3000); await pi.browser.screenshot(d + "/beside-new.png");
	await pi.browser.size({ width: 390, height: 844, phone: true } as never); await wait(1000);
	const s = (await sessionsIn(pi))[0]!; await pi.open(s); await wait(3000); await pi.browser.screenshot(d + "/beside-phone.png");
	console.log("ERRS", pi.browser.errors.slice(0, 4), JSON.stringify(pi.server.errors).slice(0, 700));
});
