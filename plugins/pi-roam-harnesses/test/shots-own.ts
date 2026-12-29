// Pictures of a harness's own subagents beside Pi's: `npm run shots:own -- [folder]`.
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { openPi, wait } from "./engine-page.ts";

// No picture says where its maker is.
process.env.TZ = "Europe/Madrid";
process.env.FAKE_ACP_STEERS = "yes";
const folder = resolve(process.argv[2] ?? "/tmp/harnesses-shots");
await mkdir(folder, { recursive: true });
const wide = { ...DESKTOP, width: 1200, height: 800 };
const pi = await openPi(wide, {}, true);
const shot = async (name: string) => {
	await wait(1_000);
	await pi.browser.screenshot(join(folder, `${name}.png`));
};
const both = async (name: string) => {
	await shot(name);
	await pi.browser.colorScheme("light");
	await shot(`${name}-light`);
	await pi.browser.colorScheme("dark");
};
const press = (selector: string) => pi.browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
const own = (name: string, about: string, task: string, steps: unknown[], more: object = {}) => ({
	name,
	about,
	task,
	model: "Haiku",
	steps,
	...more,
});
const look = (title: string, output: string) => ({ tool: { title, kind: "read", input: { file: title }, output } });
const hold = { hold: pi.never };
try {
	await pi.plan("Bring the docs up to date", [{ say: "I read the docs." }, hold]);
	const reviewer = own(
		"Review the cart",
		"Explore",
		"Look for rounding mistakes in the cart. Change nothing but cart.ts.",
		[
			{ think: "The total comes from two places." },
			look("Read src/cart.ts", "const total = round(sum);"),
			{ tool: { title: "npm test", input: { command: "npm test" }, output: "42 passed" } },
			{
				tool: {
					title: "Edit src/cart.ts",
					kind: "edit",
					input: { file: "src/cart.ts" },
					diff: { path: "src/cart.ts", oldText: "return round(round(sum));", newText: "return round(sum);" },
				},
			},
			{ say: "The total was rounded **twice** in `src/cart.ts`. I took one out, and the tests pass." },
			{ own: own("Check the callers", "Explore", "Who calls total()?", [look("Search total(", "3 files"), hold]) },
		],
	);
	await pi.plan("Check the cart", [
		{ say: "I split this up." },
		{
			lead: {
				name: "delegate",
				arguments: { name: "docs", model: "codex/big", task: "Bring the docs up to date." },
			},
		},
		{
			owns: [
				reviewer,
				own("Find dead code", "Explore", "x", [{ say: "None." }]),
				own("Measure the page", "general-purpose", "x", [], { fails: "The model is overloaded. Try again later." }),
			],
		},
	]);
	const session = await pi.start("Check the cart", pi.harness("claude-code"), "Check the cart, with help.");
	await pi.open(session);
	await wait(5_000);
	await both("chat");
	await press("[data-harness-own-pill]");
	await both("list");
	await pi.browser.click("[data-harness-own-row=a1] button");
	await both("opened");
	await pi.browser.size(PHONE);
	await both("phone-opened");
	await pi.browser.size(wide);
	await pi.open(session);
	await wait(2_000);
	await pi.browser.size(PHONE);
	await both("phone-chat");
	await press("[data-harness-own-pill]");
	await both("phone-list");
	console.log(pi.browser.errors.slice(0, 5));
} finally {
	delete process.env.FAKE_ACP_STEERS;
	await pi.close();
}
