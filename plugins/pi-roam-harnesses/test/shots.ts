// Pictures of the plugin on a throwaway Pi with a scripted model, a stand-in harness and made-up content:
// `CHROMIUM_BIN=<chromium> npm run shots -- [folder]`. Your own Pi is never touched, and no harness of yours is started.
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { openPi, wait } from "./engine-page.ts";

// No picture says where its maker is.
process.env.TZ = "Europe/Madrid";
const folder = resolve(process.argv[2] ?? "/tmp/harnesses-shots");
await mkdir(folder, { recursive: true });

const run = (command: string, output: string) => ({ tool: { title: command, input: { command }, output } });
const soon = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();
process.env.FAKE_ACP_LIMITS = JSON.stringify({
	pools: [
		{
			poolId: "plan",
			meters: [
				{ meterId: "five", label: "5-hour limit", usedPercent: 42, resetsAt: soon(2) },
				{ meterId: "week", label: "Weekly limit", usedPercent: 18, resetsAt: soon(70) },
			],
		},
	],
});
const pi = await openPi({ ...DESKTOP, width: 1440 });
try {
	const shot = async (name: string) => {
		await wait(1_500);
		await pi.browser.screenshot(join(folder, `${name}.png`));
	};
	const agents = [
		{
			name: "claude-review",
			harness: "claude-code",
			steps: [run("git diff main", "3 files changed"), { ask: "npm audit fix", always: true }, { say: "Reviewed." }],
		},
		{
			name: "codex-tests",
			harness: "codex",
			steps: [
				run("npm test", "42 passed"),
				{ say: "All 42 tests pass. `checkout.test.ts` has no case for an empty cart; I'd add one." },
			],
		},
		{
			name: "opencode-docs",
			harness: "opencode",
			steps: [run("rg checkout docs", "docs/checkout.md"), { hold: pi.never }],
		},
	];
	const lead = await pi.model([
		pi.spawning(agents),
		"Claude Code reviews the branch, Codex runs the tests and OpenCode looks after the docs. I go on with the form meanwhile.",
		"Codex is done: all 42 tests pass, and it misses a case for an empty cart. I'll add it.",
	]);
	const main = await pi.start(
		"Ship the checkout",
		lead,
		"Review the branch, run the tests and bring the docs up to date.",
	);
	const diff = {
		path: "src/cart.ts",
		oldText: "export const total = (cart: Cart) => sum(cart.items);\nexport const legacyTotal = total;",
		newText: "export const total = (cart: Cart) => sum(cart.items);",
	};
	const availableCommands = [
		{ name: "review", description: "Review the changes in this folder" },
		{ name: "init", description: "Look at the project and write down its rules" },
	];
	const entries = [
		{ content: "Find where the cart is used", priority: "medium", status: "completed" },
		{ content: "Fix the total", priority: "medium", status: "in_progress" },
		{ content: "Run the cart's tests", priority: "medium", status: "pending" },
	];
	const steps = [
		{ tell: { sessionUpdate: "available_commands_update", availableCommands } },
		{ tell: { sessionUpdate: "plan", entries } },
		{ say: "I look for where the cart is used first." },
		run("rg legacyTotal src", "src/cart.ts:2"),
		{ tool: { title: "Edit src/cart.ts", kind: "edit", input: { file: "src/cart.ts" }, output: "", diff } },
		run("npm test -- cart", "8 passed"),
		{ tell: { sessionUpdate: "usage_update", used: 48_200, size: 200_000, cost: { amount: 0.42, currency: "USD" } } },
		{ say: "`legacyTotal` wasn't used anywhere. I removed it, and the cart's 8 tests pass." },
	];
	const wish = "Is legacyTotal in the cart still used? If not, take it out.";
	await pi.plan(wish, steps);
	const own = await pi.start("Tidy the cart", pi.harness("claude-code"), wish);
	await wait(7_000);
	await pi.open(main);
	await wait(3_000);
	await shot("subagents");
	await pi.open(own);
	await wait(3_000);
	await pi.browser.evaluate(
		`[...document.querySelectorAll("button")].find((one) => one.innerText.includes("steps"))?.click()`,
	);
	await shot("session");
	await pi.browser.click("[data-harness-plan] summary");
	await pi.browser.type("[data-message]", "/");
	await shot("commands");
	await pi.open(pi.home);
	await wait(2_000);
	await pi.browser.click("[data-harness-choice=codex]");
	await shot("new");
	await pi.browser.click("[data-composer-footer] button");
	await shot("models");
	await pi.open(main);
	await wait(2_000);
	await pi.browser.evaluate(
		`[...document.querySelectorAll("button, a")].find((one) => /inbox/i.test(one.getAttribute("aria-label") ?? one.title ?? ""))?.click()`,
	);
	await wait(1_500);
	await pi.browser.evaluate(
		`[...document.querySelectorAll("button, a")].find((one) => one.innerText.includes("npm audit fix"))?.click()`,
	);
	await shot("question");
	await pi.openThing(pi.root, pi.engines);
	await wait(2_500);
	await shot("settings");
	await pi.browser.size(PHONE);
	await pi.open(main);
	await wait(3_000);
	await shot("phone");
	console.log(pi.browser.errors.slice(0, 5), pi.server.errors.map((one) => JSON.stringify(one)).slice(0, 5));
} finally {
	await pi.close();
}
