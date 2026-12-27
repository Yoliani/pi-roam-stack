// Beside another plugin that replaces the model picker too: with Pi chosen theirs shows, whenever it comes, goes or
// changes, and the row works.
import assert from "node:assert/strict";
import { cp, readFile, rename, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import { DESKTOP, owner } from "@earendil-works/pi-roam/v1/testing";
import { openPi } from "./engine-page.ts";

let pi: Awaited<ReturnType<typeof openPi>>;
before(async () => {
	pi = await openPi(DESKTOP);
});
after(() => pi.close());

const theirs = `document.querySelector("[data-composer-footer] [data-their-picker]")`;
const row = `document.querySelector("[data-harness-choice=codex]")`;
const says = (words: string) => pi.browser.wait(`${theirs}?.innerText === ${JSON.stringify(words)}`);
const isPis = () =>
	pi.browser.wait(
		`${theirs} === null && document.querySelector("[data-composer-footer]")?.innerText.includes("faux") === true`,
	);
/** Its folder: Pi goes by the folders' names where two plugins replace the same component. */
const folder = (name: string) => join(pi.server.userRoot, name);
const turn = async (on: boolean) => {
	const client = await pi.server.client(await owner(pi.server, context), context);
	const answer = await client.root(
		async (ctx) =>
			(await ctx.get(ControlPlugins, {})).switch({ plugins: ["edgardo.stand-in"], on, others: "leave" }, ctx),
		context,
	);
	assert.equal(answer.kind, "delivered");
};
it("keeps their picker with the row, as it comes, is switched off and on, and changes, with the page open", async () => {
	await pi.open(pi.home);
	await pi.browser.wait(`${row} !== null`);
	await isPis();
	assert.deepEqual(pi.browser.errors, []);
	await cp(resolve(import.meta.dirname, "other-picker"), folder("pi-roam-look-alike"), { recursive: true });
	await pi.server.apply(context);
	await says("Their picker");
	await turn(false);
	await isPis();
	await turn(true);
	await says("Their picker");
	const code = join(folder("pi-roam-look-alike"), "web.tsx");
	await writeFile(code, (await readFile(code, "utf8")).replace("Their picker", "Their new picker"));
	await pi.server.apply(context);
	await says("Their new picker");
	assert.ok(await pi.browser.evaluate(`${row} !== null`));
});

it("draws theirs where Pi is chosen, on New and in a chat, without the harnesses in it", async () => {
	const session = await pi.start("Chat", await pi.model(["I am Pi."], "Talker"), "Hello");
	const listed = () =>
		pi.browser.evaluate<string>(
			`${theirs}.dataset.theirPicker + document.querySelector("[data-their-commands]").dataset.theirCommands`,
		);
	await pi.open(pi.home);
	await says("Their new picker");
	await pi.browser.wait(`${row} !== null`);
	assert.doesNotMatch(await listed(), /its own agent/);
	await pi.browser.click("[data-harness-choice=codex]");
	await pi.browser.wait(`${theirs} === null`);
	await pi.browser.click("[data-harness-choice=pi]");
	await says("Their new picker");
	await pi.open(session);
	await says("Their new picker");
	assert.doesNotMatch(await listed(), /its own agent/);
	assert.ok(await pi.browser.evaluate(`document.querySelector("[data-harness-button]") !== null`));
});

it("leaves theirs as it is, the harnesses among its models, where their folder comes before ours", async () => {
	await rename(folder("pi-roam-look-alike"), folder("a-picker"));
	await pi.server.apply(context);
	await pi.open(pi.home);
	await says("Their new picker");
	await pi.browser.wait(`${theirs}?.dataset.theirPicker.includes("its own agent") === true`);
	assert.ok(await pi.browser.evaluate(`${row} === null`));
});
