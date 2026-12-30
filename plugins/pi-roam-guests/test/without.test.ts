// A Pi without the Captains plugin, or with one too old to say whose words direct a captain: nothing of it is there, and
// the guest works as before.
import assert from "node:assert/strict";
import { it } from "node:test";
import { type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { refused } from "@earendil-works/pi-roam/v1/testing";
import { answersIn, passIn, testPi } from "./pi.ts";

for (const captains of ["none", "0.15.0"])
	it(`shows and gives nothing with ${captains === "none" ? "no Captains" : `Captains ${captains}`}`, async () => {
		const pi = await testPi({ captains });
		try {
			const grace = await pi.makeGuest("Grace");
			const captain =
				captains === "none" ? ("captain" as WorkspaceId) : (await pi.makeCaptain("Data", ["Noted."])).captain;
			const configure = <T>(act: (it: never, ctx: never) => Promise<T>) =>
				pi.guest(grace.guest, (it, ctx) => act(withTicks(it, "configure")! as never, ctx as never));
			type It = Record<"captains" | "setWrites" | "pick", (args: object, ctx: never) => Promise<unknown>>;
			assert.equal(await configure((it: It, ctx) => it.captains({}, ctx)), null);
			await configure((it: It, ctx) => it.setWrites({ on: true }, ctx));
			await refused(configure((it: It, ctx) => it.pick({ captain, on: true }, ctx)));
			const { body } = await pi.ask(grace.key, "tools/list");
			assert.deepEqual(
				body.result.tools.map(({ name }: { name: string }) => name),
				["pi_answer"],
			);
			assert.equal(await pi.use(grace.key, "pi_tell_captain", { captain, text: "Hi" }), "error: Unknown tool");

			const chat = await pi.makeChat(["Grace has it."]);
			await pi.say(chat, "hello", [grace]);
			const call = passIn((await pi.bot.call(1)).context);
			assert.equal(await pi.use(grace.key, "pi_answer", { call, text: "Hi" }), "Your answer is in the chat");
			await pi.entries(chat, (all) => answersIn(all) === 1);
			assert.deepEqual(pi.server().errors, []);
		} finally {
			await pi.close();
		}
	});
