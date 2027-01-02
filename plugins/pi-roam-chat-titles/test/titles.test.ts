// The titles on a real Pi with real session workers and a scripted model.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { person } from "@earendil-works/pi-roam/v1/testing";
import { piName } from "../text.ts";
import { asked, askedTimes, pause, type World, world } from "./world.ts";

let w: World;
before(async () => {
	w = await world();
});
after(() => w?.close());

/** Longer than a request's retry. */
const SETTLED = 3_000;

describe("the first message", () => {
	it("names the chat until a model's title replaces it, and the chat doesn't wait", async () => {
		const session = await w.session();
		const [log, go] = [w.file("a.log"), w.file("a.go")];
		const text = `Fix the login [log=${log}] [wait=${go}] [say="Login fix on Safari."]`;
		// Answered while the title's model is still held.
		await w.say(session, text);
		await askedTimes(log, 1);
		assert.equal(await w.name(session), piName(text));
		await w.release(go);
		assert.equal(await w.named(session, "Login fix on Safari"), "Login fix on Safari");
		const [request] = await asked(log);
		// The chat's own model: the scripted Pi has no OpenAI Codex.
		assert.equal(request!.model, "chat");
		assert.equal(request!.reasoning, "off");
		// The said text alone, as data, with no sender block.
		assert.equal(request!.content, `<messages>\n${text}\n</messages>\nThe title:`);

		await w.say(session, `and now the logout [log=${log}]`);
		await pause(SETTLED);
		assert.equal((await asked(log)).length, 1, "only the first message");
		assert.equal(await w.name(session), "Login fix on Safari");
	});

	it("is the name Pi makes, also of one cut inside a character and with line breaks", async () => {
		const session = await w.session();
		const log = w.file("b.log");
		const text = `[log=${log}]\n\n  [say=Smiling faces]\t${"x".repeat(60)}${"😀".repeat(40)}`;
		await w.say(session, text);
		await w.named(session, "Smiling faces");
	});

	it("goes to the model a person chose", async () => {
		await w.set({ model: { provider: w.provider, model: "namer" as never, thinking: "off" } });
		const session = await w.session();
		const log = w.file("c.log");
		await w.say(session, `Order the parts [log=${log}]`);
		await w.named(session, "A scripted title");
		assert.equal((await asked(log))[0]!.model, "namer");
		await w.set({ model: null });
	});

	it("asks nothing about a chat someone named, such as a captain's crew", async () => {
		const session = await w.session("Release notes");
		const log = w.file("d.log");
		await w.say(session, `Write them [log=${log}]`);
		// Past the time Pi has to name a session.
		await pause(11_000);
		assert.deepEqual(await asked(log), []);
		assert.equal(await w.name(session), "Release notes");
	});

	it("never replaces a name given while the model writes", async () => {
		const session = await w.session();
		const [log, go] = [w.file("e.log"), w.file("e.go")];
		await w.say(session, `Plan the trip [log=${log}] [wait=${go}]`);
		await askedTimes(log, 1);
		await w.rename(session, "Mine");
		await w.release(go);
		await pause(SETTLED);
		assert.equal(await w.name(session), "Mine");
		assert.equal((await asked(log)).length, 1);
	});

	for (const [what, words] of [
		["fails", "[fail]"],
		["is cut short", "[cut]"],
		["says nothing usable", '[say="..."]'],
	] as const) {
		it(`keeps Pi's name when the model ${what}, and asks once more at most`, async () => {
			const session = await w.session();
			const log = w.file(`f-${words.length}${what.length}.log`);
			const text = `Tidy up [log=${log}] ${words}`;
			await w.say(session, text);
			await askedTimes(log, 2);
			await pause(SETTLED);
			await w.say(session, `again [log=${log}]`);
			await pause(SETTLED);
			assert.equal((await asked(log)).length, 2);
			assert.equal(await w.name(session), piName(text));
		});
	}

	it("does nothing while switched off, and doesn't name that chat once switched on", async () => {
		await w.set({ on: false });
		const session = await w.session();
		const log = w.file("g.log");
		const text = `Quiet one [log=${log}]`;
		await w.say(session, text);
		assert.deepEqual(await w.write(session), { none: "off" });
		await w.set({ on: true });
		await w.say(session, `more [log=${log}]`);
		await pause(SETTLED);
		assert.deepEqual(await asked(log), []);
		assert.equal(await w.name(session), piName(text));
	});
});

describe("Write a new title", () => {
	it("names from the recent messages, over a name someone gave, for who may rename", async () => {
		const session = await w.session("Old name");
		const log = w.file("h.log");
		await w.say(session, `Compare the two parsers [log=${log}]`);
		await w.say(session, "now only the streaming one [say=Streaming parser]");
		assert.deepEqual(await w.write(session), { title: "Streaming parser" });
		assert.equal(await w.name(session), "Streaming parser");
		const [request] = await asked(log);
		assert.match(
			request!.content,
			/^<messages>\nUser: Compare the two parsers.*\n\nAssistant: ok, done\n\nUser: now/s,
		);
	});

	it("is refused without Rename, before any model is asked", async () => {
		const session = await w.session("Theirs");
		const log = w.file("i.log");
		await w.say(session, `Read only [log=${log}]`);
		const guest = await person(w.server, { name: "Ada", in: [session], role: "participant" }, context);
		assert.deepEqual(await w.write(session, guest), { none: "right" });
		assert.deepEqual(await asked(log), []);
		assert.equal(await w.name(session), "Theirs");
	});
});

describe("a restart in the middle", () => {
	it("asks once more and names the chat", async () => {
		const session = await w.session();
		const [log, go] = [w.file("j.log"), w.file("j.go")];
		await w.say(session, `Move the data [log=${log}] [wait=${go}] [say=Data move]`);
		await askedTimes(log, 1);
		w = await w.restart();
		await w.release(go);
		// The session's worker starts when the session is used again.
		await w.say(session, "go on");
		await w.named(session, "Data move");
		assert.equal((await asked(log)).length, 2);
		// A worker that has run nothing yet can be asked for a new title.
		w = await w.restart();
		await w.rename(session, "Mine");
		assert.deepEqual(await w.write(session), { title: "Data move" });
		assert.equal(await w.name(session), "Data move");
	});
});
