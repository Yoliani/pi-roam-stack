// Which sessions the Tidy plugin is told to leave alone.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { type TestPi, testPi, wake } from "./pi.ts";

let pi: TestPi;
beforeEach(async () => {
	pi = await testPi();
});
afterEach(() => pi.close());

it("names the sessions an automation is to wake, until it is paused, and those a run is under way in", async () => {
	const [woken, other] = [await pi.makeSession("Woken", {}), await pi.makeSession("Other", {})];
	const told = () => pi.store((store, ctx) => store.woken({ sessions: [other, woken] }, ctx));
	assert.deepEqual(await told(), []);
	const automation = await pi.make({ target: wake(woken) });
	assert.deepEqual(await told(), [woken]);
	await pi.onMine(pi.owner, async (mine, ctx) => void (await mine.pause({ automation }, ctx)));
	assert.deepEqual(await told(), []);
	const run = await pi.store((store, ctx) => store.claimNow({ automation, now: Date.now() as never }, ctx));
	await pi.store((store, ctx) =>
		store.sending({ run, session: woken, conversation: "1" as never, born: false, now: Date.now() as never }, ctx),
	);
	assert.deepEqual(await told(), [woken]);
});
