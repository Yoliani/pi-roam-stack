// Pictures of a harness's model, effort and speed, as `shots.ts` makes the others: `CHROMIUM_BIN=<chromium> node
// --import @earendil-works/pi-roam/v1/testing/register test/shots-models.ts [folder]`.
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { openPi, wait } from "./engine-page.ts";

// No picture says where its maker is.
process.env.TZ = "Europe/Madrid";
process.env.FAKE_ACP_SPEEDS = "refuses";
const folder = resolve(process.argv[2] ?? "/tmp/harnesses-shots");
await mkdir(folder, { recursive: true });
const pi = await openPi({ ...DESKTOP, width: 1200, height: 800 }, {}, true);
const footer = "[data-composer-footer]";
const shot = async (name: string) => {
	await wait(1_200);
	await pi.browser.screenshot(join(folder, `${name}.png`));
};
const model = async (words: string) => {
	await pi.browser.click(`${footer} [data-providers-model-trigger]`);
	await pi.browser.type("input[type=text], input[role=combobox]", words);
	await pi.browser.enter();
	await wait(500);
};
try {
	await pi.open(pi.home);
	await wait(1_500);
	await pi.browser.click("[data-harness-choice=codex]");
	await wait(800);
	await pi.browser.click(`${footer} [data-providers-model-trigger]`);
	await shot("own-models");
	await pi.browser.escape();
	await model("Big-6");
	await pi.browser.click(`${footer} [data-harness-speed]`);
	await shot("speed");
	await pi.browser.click("[data-harness-pick-speed=fast]");
	await shot("new-fast");
	await pi.browser.colorScheme("light");
	await pi.browser.click(`${footer} [data-harness-speed]`);
	await shot("speed-light");
	await pi.browser.escape();
	await pi.browser.size(PHONE);
	await shot("phone-new-light");
	await pi.browser.colorScheme("dark");
	await pi.browser.click(`${footer} [data-harness-speed]`);
	await shot("phone-speed");
	await pi.browser.escape();
	await pi.browser.click("[data-harness-choice=devin]");
	await wait(500);
	await model("GPT-9");
	await pi.browser.click(`${footer} [data-harness-speed]`);
	await shot("phone-devin");
	await pi.browser.escape();
	const session = await pi.start(
		"Tidy the cart",
		{ ...pi.harness("codex/big+fast"), thinking: "high" as never },
		"Is legacyTotal in the cart still used?",
	);
	await pi.open(session);
	await wait(2_000);
	await shot("phone-chat");
	await pi.browser.size({ ...DESKTOP, width: 1200, height: 800 });
	await shot("chat-refused");
	await writeFile(pi.listsAre("fails"), "");
	await pi.openThing(pi.root, pi.engines);
	await wait(2_000);
	await shot("settings-models");
	console.log(pi.browser.errors.slice(0, 5));
} finally {
	delete process.env.FAKE_ACP_SPEEDS;
	await pi.close();
}
