// What a captain reads of another session, on a real server with real workers: what is quoted, its pages, and whose
// sessions it may read.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type SessionId,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import type { Transcript } from "../contract.ts";
import { eventually, onCrew, type TestPi, testPi } from "./pi.ts";

let pi: TestPi;
let captain: WorkspaceId;
let chat: SessionId;

beforeEach(async () => {
	pi = await testPi();
	captain = await pi.makeCaptain("Web", { location: pi.at(), model: await pi.model("Captain", ["Noted."]) });
	chat = await eventually("the captain's chat", async () => (await pi.summaryOf(captain))?.session);
});
afterEach(() => pi.close());

const agentOf = (session: SessionId) => ({ kind: "worker", session }) as const;

const read = (session: SessionId, page: { before?: number; limit?: number } = {}, as = chat): Promise<Transcript> =>
	onCrew(pi, agentOf(as), as, (crew, ctx) => withTicks(crew, "work")!.transcript({ session, ...page }, ctx));

const say = (session: SessionId, text: string) =>
	pi.asServer(async (ctx) => {
		const author = { kind: "person", person: pi.owner.person, name: "Ana" } as const;
		await (await ctx.get(SessionControl, { session })).send({ text, author, requestId: text }, ctx);
	});

const answered = (session: SessionId, words: string) =>
	eventually(words, async () => {
		const now = await read(session);
		return (
			now.state !== "working" &&
			now.entries.some(({ from, text }) => from === "agent" && text.includes(words)) &&
			now
		);
	});

const lines = ({ entries }: Transcript) => entries.map(({ from, name, text }) => [from, name, text]);

it("quotes who said what in a crew session, the newest first, with tools by name alone", async () => {
	const model = await pi.model("Crew", [
		callAnswer("bash", { command: "echo SECRET-ARGUMENT" }),
		"Both PRs are ready. Shall I merge them?",
	]);
	const session = await pi.makeSession(captain, "Merger", { model });
	await say(session, "Look at the PRs");
	const now = await answered(session, "Shall I merge");
	assert.equal(now.state, "idle", "idle, though it waits for an answer");
	assert.deepEqual(lines(now), [
		["agent", undefined, "Both PRs are ready. Shall I merge them?"],
		["agent", undefined, "[tool: bash]"],
		["person", "Ana", "Look at the PRs"],
	]);
	assert.equal(now.next, null);
	assert.doesNotMatch(JSON.stringify(now), /SECRET/);
	assert.ok(now.entries.every(({ at }) => at !== null && at > 0));
});

it("says that a question of the session's still waits for a person", async () => {
	const ask = `return await tools.pi__things__workspace__ask({ question: "Merge now?" })`;
	const model = await pi.model("Crew", [callAnswer("codemode", { code: ask }), "I asked."]);
	const session = await pi.makeSession(captain, "Asker", { model });
	await say(session, "Go");
	const now = await eventually("the open question", async () => {
		const page = await read(session);
		return page.entries.some(({ from, text }) => from === "note" && text.includes("OPEN")) && page;
	});
	assert.match(now.entries.find(({ from }) => from === "note")!.text, /still waits for a person's answer/);
});

it("gives a long transcript in pages that neither repeat nor leave out", async () => {
	const model = await pi.model("Crew", ["One.", "Two.", `Three. ${"x".repeat(9_000)}`]);
	const session = await pi.makeSession(captain, "Talker", { model });
	for (const [text, words] of [
		["First", "One."],
		["Second", "Two."],
		["Third", "Three."],
	] as const) {
		await say(session, text);
		await answered(session, words);
	}
	const pages: Transcript[] = [];
	for (let before: number | undefined; pages.length === 0 || before !== undefined; ) {
		const page = await read(session, { limit: 2, ...(before === undefined ? {} : { before }) });
		pages.push(page);
		assert.ok(page.entries.length <= 2 && pages.length < 9);
		before = page.next ?? undefined;
	}
	const said = pages.flatMap(({ entries }) => entries);
	assert.deepEqual(
		said.map(({ text }) => text.split(/[. ]/)[0]),
		["Three", "Third", "Two", "Second", "One", "First"],
	);
	assert.match(said[0]!.text, /\[cut here\]$/);
	assert.ok(said[0]!.text.length < 8_100);
});

it("reads a session outside its crew only by a role its agent has there, and lets nobody else read through it", async () => {
	const model = await pi.model("Other", ["Theirs."]);
	const elsewhere = await pi.makeSession(pi.root, "Elsewhere", { model });
	const member = await pi.makeSession(captain, "Member", { model: await pi.model("Member", ["Mine."]) });
	await say(elsewhere, "Go");
	await assert.rejects(read(elsewhere), /not in your crew, and you have no role there/);
	await assert.rejects(read(captain as string as SessionId), /not in your crew, and you have no role there/);
	await assert.rejects(read(chat, {}, member), /only the captain's own agent/);
	const share = async (role: "viewer" | null) =>
		(await pi.server().client(pi.owner, context)).root(async (ctx) => {
			const place = withTicks(await ctx.get(Workspace, { workspace: elsewhere }), "share")!;
			const party = { kind: "agent", session: chat } as const;
			if (role === null) await place.unsetRole({ party }, ctx);
			else await place.setRole({ party, role }, ctx);
		}, context);
	await share("viewer");
	assert.deepEqual(lines(await answered(elsewhere, "Theirs."))[0], ["agent", undefined, "Theirs."]);
	await share(null);
	await assert.rejects(read(elsewhere), /no role there/);
});

it("is the captain's own tool, and its prompt says that idle is not finished", async () => {
	const script = `const [{ session }] = (await tools.edgardo__captains__crew__list({})).crew;
		return (await tools.edgardo__captains__crew__transcript({ session, limit: 1 })).entries[0].text`;
	const model = await pi.model("Reader", [
		callAnswer("codemode", { code: script }),
		"It waits for a word on the merge.",
	]);
	captain = await pi.makeCaptain("Reader", { location: pi.at(), model });
	chat = await eventually("the captain's chat", async () => (await pi.summaryOf(captain))?.session);
	const crewModel = await pi.model("Crew", ["Ready. Merge it?"]);
	const session = await pi.makeSession(captain, "Merger", { model: crewModel });
	await say(session, "Go");
	// Its report wakes the captain, which then looks.

	const said = await eventually("its answer", async () => {
		const text = await pi.transcript(chat);
		return text.includes("It waits for a word") && text;
	});
	assert.doesNotMatch(said, /"isError":true/);
	assert.match(said, /"role":"toolResult".*Ready\. Merge it\?/);
	assert.match(said, /Idle is not finished/);
});
