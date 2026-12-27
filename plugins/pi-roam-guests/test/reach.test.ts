// The way out: to public https addresses only, whatever a name resolves to at that moment.
import assert from "node:assert/strict";
import dns from "node:dns";
import { it, mock } from "node:test";
import { isPublic, knock, publicUrl, ring } from "../server/reach.ts";

it("takes public https addresses only", () => {
	for (const text of [
		"http://hook.example.com/a",
		"https://localhost/a",
		"https://pi/a",
		"https://pi.local/a",
		"https://pi.home.arpa",
		"https://127.0.0.1/a",
		"https://2130706433/a",
		"https://0x7f.1/a",
		"https://10.1.2.3",
		"https://192.168.1.4",
		"https://169.254.169.254/latest",
		"https://100.100.1.1",
		"https://[::1]/",
		"https://[::ffff:127.0.0.1]/",
		"https://[fd00::1]/",
		"https://user:pass@hook.example.com/",
		"file:///etc/hosts",
		"hook.example.com",
		"",
	])
		assert.equal(publicUrl(text), undefined, text);
	assert.equal(publicUrl(" https://hook.example.com/a?b=c#d ")?.href, "https://hook.example.com/a?b=c");
	assert.deepEqual(["8.8.8.8", "2606:4700::1", "x"].map(isPublic), [true, true, false]);
});

it("refuses a public name that leads to a private address, before anything is sent", async () => {
	let addresses = [{ address: "127.0.0.1", family: 4 }];
	const lookup = mock.method(dns, "lookup", (_name: string, _options: object, done: (...args: unknown[]) => void) =>
		done(null, addresses),
	);
	const hook = { url: "https://hook.example.com/a", key: "k" };
	try {
		assert.equal(await ring(hook, "id", "text"), "private");
		// One private address among public ones is enough.
		addresses = [
			{ address: "8.8.8.8", family: 4 },
			{ address: "192.168.0.1", family: 4 },
		];
		assert.equal(await ring(hook, "id", "text"), "private");
		assert.equal(await knock("https://door.example.com", "mark"), "private");
		assert.equal(lookup.mock.callCount(), 3);
		assert.equal(await ring({ ...hook, url: "https://10.0.0.1/a" }, "id", "text"), "private");
		assert.equal(lookup.mock.callCount(), 3);
	} finally {
		lookup.mock.restore();
	}
});
