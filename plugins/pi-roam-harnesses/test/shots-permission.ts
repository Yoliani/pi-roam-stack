// Pictures of what a harness may do without asking, as `shots-models.ts` makes those of its model: `npm run
// shots:permission -- [folder]`.
import { mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { openPi, wait } from "./engine-page.ts";

// No picture says where its maker is.
process.env.TZ = "Europe/Madrid";
process.env.FAKE_ACP_SPEEDS = "yes";
const folder = resolve(process.argv[2] ?? "/tmp/harnesses-shots");
await mkdir(folder, { recursive: true });
const wide = { ...DESKTOP, width: 1200, height: 800 };
const pi = await openPi(wide, {}, true);
const shot = async (name: string) => {
	await wait(1_000);
	await pi.browser.screenshot(join(folder, `${name}.png`));
};
const button = (at = "[data-composer-footer]") => `${at} button[data-harness-level]`;
const choose = async (level: string, at?: string) => {
	await pi.browser.click(button(at));
	await wait(300);
	await pi.browser.click(`[data-harness-pick-level=${level}]`);
	await wait(500);
};
const both = async (name: string) => {
	await shot(name);
	await pi.browser.colorScheme("light");
	await shot(`${name}-light`);
	await pi.browser.colorScheme("dark");
};
try {
	await pi.open(pi.home);
	await wait(1_500);
	await pi.browser.click("[data-harness-choice=claude-code]");
	await wait(800);
	await both("bypass-new");
	await pi.browser.click(button());
	await both("bypass-menu");
	await pi.browser.escape();
	for (const level of ["ask", "edits", "auto", "plan"]) {
		await choose(level);
		await shot(`level-${level}`);
	}
	await choose("bypass");
	await pi.browser.click("[data-harness-choice=devin]");
	await wait(500);
	await pi.browser.size(PHONE);
	await both("phone-new");
	await pi.browser.click(button());
	await both("phone-menu");
	await pi.browser.escape();
	const session = await pi.start(
		"Tidy the cart",
		{ ...pi.harness("codex/big+fast"), thinking: "high" as never },
		"Is legacyTotal in the cart still used?",
	);
	await pi.open(session);
	await wait(2_000);
	await both("phone-chat");
	await pi.browser.size(wide);
	await both("chat-bypass");
	await choose("ask");
	await shot("chat-ask");
	process.env.FAKE_ACP_REFUSES = "bypassPermissions";
	const refused = await pi.start("Fix the total", pi.harness("claude-code"), "Fix the total in the cart");
	await pi.open(refused);
	await wait(2_000);
	await shot("chat-refused-bypass");
	delete process.env.FAKE_ACP_REFUSES;
	for (const harness of ["codex", "claude-code"] as const) await pi.startsAt(harness, "ask");
	const lead = await pi.model([
		pi.spawning([
			{ name: "codex-tests", harness: "codex", steps: [{ ask: "npm test" }, { say: "Passed." }] },
			{ name: "claude-docs", harness: "claude-code", steps: [{ say: "I read the docs." }, { hold: pi.never }] },
		]),
		"Codex runs the tests and Claude Code looks after the docs.",
		"codex-tests waits for your answer: it wants to run `npm test`.",
		"Noted.",
	]);
	const main = await pi.start("Ship the checkout", lead, "Run the tests and bring the docs up to date.");
	await pi.open(main);
	await wait(3_000);
	await both("parent-waits");
	await pi.browser.size(PHONE);
	await shot("phone-parent");
	await pi.browser.size(wide);
	await pi.openThing(pi.root, pi.engines);
	await wait(2_000);
	await shot("settings-levels");
	console.log(pi.browser.errors.slice(0, 5));
} finally {
	delete process.env.FAKE_ACP_SPEEDS;
	delete process.env.FAKE_ACP_REFUSES;
	await pi.close();
}
