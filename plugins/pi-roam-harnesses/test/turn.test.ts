// One conversation's harness without Pi (`engine/turn.ts`): what only its launch, its places and its prompt decide.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import type { Message } from "@earendil-works/pi-roam/v1/worker";
import { type Launch, launchHere, withLoginPath } from "../acp/launch.ts";
import { ENGINE_API } from "../engine/contract.ts";
import { toldOf } from "../engine/prompt.ts";
import { Slots } from "../engine/slots.ts";
import { HarnessTurns } from "../engine/turn.ts";
import { commandVariable, HARNESS_IDS } from "../harnesses.ts";

let folder: string;
beforeEach(() => {
	folder = realpathSync(mkdtempSync(join(tmpdir(), "harness-turn-")));
	for (const id of HARNESS_IDS)
		process.env[commandVariable(id)] = fileURLToPath(new URL("fake-harness.mjs", import.meta.url));
	process.env.FAKE_ACP_LOG = join(folder, "log");
});
afterEach(() => {
	for (const name of ["FAKE_ACP_LOG", ...HARNESS_IDS.map(commandVariable)]) delete process.env[name];
	rmSync(folder, { recursive: true, force: true });
});

/** A turn's words. */
async function words(turn: HarnessTurns): Promise<string> {
	for (let said = ""; ; ) {
		const event = await turn.next(undefined);
		if (event.kind === "text") said += event.text;
		if (event.kind === "done") return said;
		if (event.kind === "failed") throw event.error;
	}
}

it("runs as on another machine: by the login shell's PATH, told the full folder there", async () => {
	const elsewhere: Launch = async (argv, _cwd, output) => ({
		...(await launchHere(withLoginPath(argv), folder, output)),
		folder,
	});
	const turn = new HarnessTurns("codex", true, "~", elsewhere);
	assert.deepEqual(await turn.open(""), { session: "s1", fresh: true });
	turn.start("hi", () => {});
	assert.equal(await words(turn), "heard: hi");
	turn.close();
	// Again after its process went: the same session.
	assert.deepEqual(await turn.open("s1"), { session: "s1", fresh: false });
	turn.close();
	const cwds = readFileSync(join(folder, "log"), "utf8")
		.trim()
		.split("\n")
		.map((line) => JSON.parse(line).cwd);
	assert.deepEqual([...new Set(cwds)], [folder]);
	process.env[commandVariable("codex")] = "no-such-harness acp";
	await assert.rejects(new HarnessTurns("codex", true, "~", elsewhere).open(""), /isn't installed on this machine/);
});

it("gives places in turn, keeps one's own, and lets a waiting one leave", async () => {
	const slots = new Slots();
	const order: string[] = [];
	await slots.take("a", 1, undefined);
	await slots.take("a", 1, undefined);
	const leaving = new AbortController();
	const gone = slots.take("b", 1, leaving.signal);
	const next = slots.take("c", 1, undefined).then(() => order.push("c"));
	leaving.abort(new Error("stopped"));
	await assert.rejects(gone, /stopped/);
	assert.deepEqual(order, []);
	slots.give("a");
	await next;
	assert.ok(slots.isFull("d", 1));
	slots.give("c");
	assert.ok(!slots.isFull("d", 1));
});

it("tells a harness only what it wasn't told, and what another model said meanwhile", () => {
	const user = (text: string, timestamp: number, kind = "person"): Message => ({
		role: "user",
		content: [
			{ type: "text", text: `<sender kind="${kind}" person="p" name="Ada"/>` },
			{ type: "text", text },
		],
		timestamp,
	});
	const assistant = (text: string, api: string, timestamp: number) =>
		({ role: "assistant", content: [{ type: "text", text }], api, timestamp }) as Message;
	const all = [
		user("one", 1),
		assistant("mine", ENGINE_API, 2),
		user("two", 3),
		assistant("Pi's", "other", 4),
		user("three", 5),
	];
	assert.deepEqual(toldOf(all, 1), {
		before: "What was said before you joined this conversation:\nUser: two\nAssistant: Pi's",
		now: "three",
		isForAgent: false,
	});
	assert.deepEqual(toldOf(all, 5), { before: "", now: "", isForAgent: false });
	assert.equal(toldOf([user("task", 1, "conversation")], 0).isForAgent, true);
});
