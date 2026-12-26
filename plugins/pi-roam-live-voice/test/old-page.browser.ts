// A page opened before the plugin came, in a real Chromium on a real Pi with its real policy (page tests run without
// one). `npm run test:page` runs it with them.
import assert from "node:assert/strict";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, openPage, owner } from "@earendil-works/pi-roam/v1/testing";
import { audioWorkletPath } from "../plugin.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

it("may load the audio code with today's policy, not with the one from before", async () => {
	const folder = await mkdtemp(join(tmpdir(), "voice-old-page-"));
	const plugin = join(folder, "voice");
	await cp(ROOT, plugin, { recursive: true, filter: (path) => !/\/(node_modules|test|\.git)$/.test(path) });
	for (const name of ["ws", "undici", "proxy-from-env"])
		await cp(join(ROOT, "node_modules", name), join(plugin, "node_modules", name), { recursive: true });
	const page = await openPage(
		{ plugins: [plugin], as: owner, viewport: DESKTOP, allowWarnings: "the refusal" },
		context,
	);
	try {
		await page.open("/");
		const load = () =>
			page.browser.evaluate<string>(
				`new AudioContext().audioWorklet.addModule(${JSON.stringify(audioWorkletPath)}).then(() => "loaded", ({ name }) => name)`,
			);
		assert.equal(await load(), "loaded");
		// What such a page kept: the policy without the plugin's script. A policy in the page adds to its own.
		await page.browser.evaluate(`(() => {
			const policy = document.createElement("meta");
			policy.httpEquiv = "Content-Security-Policy";
			policy.content = "script-src " + location.origin + "/_chord/web/ 'unsafe-inline' 'unsafe-eval'";
			document.head.append(policy);
		})()`);
		// The words media/pcm.ts knows a refusal by in Chromium, and the check it makes then.
		assert.equal(await load(), "AbortError");
		assert.equal(
			await page.browser.evaluate(`fetch(${JSON.stringify(audioWorkletPath)}).then(({ ok }) => ok)`),
			true,
		);
		await page.browser.reload();
		assert.equal(await load(), "loaded", "loading the page again is the cure");
	} finally {
		await page.close(context);
		await rm(folder, { recursive: true, force: true });
	}
});
