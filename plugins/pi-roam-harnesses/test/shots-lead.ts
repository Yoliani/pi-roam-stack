// Pictures of a harness that leads others, as `shots-permission.ts` makes those of its permission: `npm run shots:lead --
// [folder] [the harness that leads]`.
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
const start = (name: string, model: string, task: string) => ({ name, model, task });
try {
	await pi.plan("Look for bugs in the cart", [{ say: "The total is rounded twice in cart.ts." }]);
	await pi.plan("Bring the docs up to date", [{ say: "I read the docs." }, { hold: pi.never }]);
	await pi.plan("rounded twice", [
		{ say: "The reviewer is right: `cart.ts` rounds the total twice. I fix that now." },
	]);
	await pi.plan("Check the cart", [
		{ say: "Two others help: one looks for bugs, one brings the docs up to date." },
		{ lead: { name: "models", arguments: { find: "claude" } } },
		{
			leads: [
				{ name: "delegate", arguments: start("reviewer", "claude-code/big", "Look for bugs in the cart.") },
				{ name: "delegate", arguments: start("docs", "codex/big", "Bring the docs up to date.") },
			],
		},
		{ say: "Both are at work. I go on when they report." },
	]);
	const session = await pi.start(
		"Check the cart",
		pi.harness(process.argv[3] ?? "codex"),
		"Check the cart, with help.",
	);
	await pi.open(session);
	await wait(6_000);
	await both("lead-chat");
	await pi.browser.size(PHONE);
	await both("phone-lead");
	await pi.browser.size(wide);
	await pi.browser.size({ ...wide, height: 1_000 });
	await pi.openThing(pi.root, pi.engines);
	await wait(2_000);
	await shot("settings");
	await pi.browser.size(wide);
	await pi.browser.evaluate(`document.querySelector("[data-harness-leads]").scrollIntoView({ block: "center" })`);
	await both("settings-lead");
	await pi.browser.size(PHONE);
	await pi.browser.evaluate(`document.querySelector("[data-harness-leads]").scrollIntoView({ block: "center" })`);
	await shot("phone-settings-lead");
	console.log(pi.browser.errors.slice(0, 5));
} finally {
	delete process.env.FAKE_ACP_STEERS;
	await pi.close();
}
