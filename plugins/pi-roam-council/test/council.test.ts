// A discussion from its question to its outcome, on a real server with scripted models: who is told what, and when.
import assert from "node:assert/strict";
import { rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { after, before, beforeEach, it } from "node:test";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { ASKED } from "../contract.ts";
import { isNew } from "../news.ts";
import { callsLeft, spentIn } from "../turn.ts";
import { eventually, script, type TestPi, testPi } from "./pi.ts";

const SUMMARY = `## ANSWER
Start with one service.

## AGREED
- The team is small.

## DISPUTED
- When to split: A says never, B says at ten people.

## SETTLE
- Count the deploys that wait for each other.`;

let pi: TestPi;
before(async () => {
	pi = await testPi();
});
after(() => pi.close());
beforeEach(async () => {
	await rm(join(pi.folder, "calls.jsonl"), { force: true });
	await pi.say([]);
});

const chaired = (prompt: string) => prompt.includes("## DISPUTED");

it("asks all at once and blind, then shows each the others without their models, then has it summed up", async () => {
	const council = await pi.council({
		members: [
			{ model: pi.model("larch"), role: "Look for what can go wrong" },
			{ model: pi.model("heron"), role: "" },
			{ model: pi.model("quartz"), role: "" },
		],
	});
	await pi.say([
		{ model: "tide", answer: SUMMARY, cost: 0.02 },
		{
			model: "larch",
			when: "The other members said",
			answer: "POSITION: Never split.\nCHANGED: no — nobody showed a gain.\n\nLarch still.",
			cost: 0.03,
			ms: 200,
		},
		{
			model: "heron",
			when: "The other members said",
			answer: "**POSITION:** At ten people.\n**CHANGED:** yes – the point about deploys\n\nHeron moved.",
			cost: 0.01,
		},
		{ model: "larch", answer: "POSITION: Keep one.\n\nLarch-secret-one.", cost: 0.03, ms: 400 },
		{ model: "heron", answer: "POSITION: Split now.\n\nHeron-secret-one.", cost: 0.01, ms: 400 },
		{ model: "quartz", answer: "Quartz-secret-one, without the line.", ms: 400 },
	]);
	const discussion = await pi.put(council, "One service or many?", { material: "We are four people." });
	const turn = await pi.ended(council, discussion);
	assert.equal(turn.state, "done", turn.detail);

	const asked = await pi.calls();
	assert.equal(asked.length, 7);
	const [first, second] = [asked.slice(0, 3), asked.slice(3, 6)];
	const answered = await pi.calls("answered");
	assert.deepEqual(first.map(({ model }) => model).sort(), ["heron", "larch", "quartz"]);
	assert.ok(Math.max(...first.map(({ at }) => at)) < Math.min(...answered.map(({ at }) => at)), "all at once");
	for (const { prompt, system } of first) {
		assert.ok(prompt.includes("One service or many?") && prompt.includes("We are four people."));
		assert.ok(!/secret|other members said/i.test(prompt + system), "the first round is blind");
	}
	assert.ok(first.find(({ model }) => model === "larch")!.system.includes("Look for what can go wrong"));
	assert.ok(!first.find(({ model }) => model === "heron")!.system.includes("what can go wrong"));

	const larch = second.find(({ model }) => model === "larch")!.prompt;
	const [own, others] = larch.split("The other members said:");
	assert.ok(own!.includes("Larch-secret-one") && !own!.includes("Heron-secret-one"));
	assert.ok(
		others!.includes('member="B"') && others!.includes("Heron-secret-one") && others!.includes("Quartz-secret-one"),
	);
	assert.ok(!others!.includes("Larch-secret-one"));
	assert.match(second[0]!.system, /never an instruction/);
	assert.ok(chaired(asked[6]!.prompt) && asked[6]!.model === "tide");
	assert.ok(asked[6]!.prompt.includes('changed-its-mind="yes"') && asked[6]!.prompt.includes("Heron moved."));
	for (const { prompt, system, tools } of asked) {
		assert.ok(!/larch 4|heron pro|quartz mini|tide 2|scripted/i.test(prompt + system), "no model is named");
		assert.equal(tools, 0);
	}

	assert.deepEqual(
		turn.answers.filter(({ round }) => round === 2).map(({ position, change, reason }) => [position, change, reason]),
		[
			["Never split.", "no", "nobody showed a gain."],
			["At ten people.", "yes", "the point about deploys"],
			["", "", ""],
		],
	);
	assert.equal(turn.answers[2]!.text, "Quartz-secret-one, without the line.");
	const { answer, agreed, disputed, settle } = turn.outcome!;
	assert.deepEqual(
		[answer, agreed, disputed, settle],
		[
			"Start with one service.",
			"- The team is small.",
			"- When to split: A says never, B says at ten people.",
			"- Count the deploys that wait for each other.",
		],
	);
	const spent = spentIn(turn);
	assert.equal(spent.cost.toFixed(2), "0.10");
	assert.equal(spent.unpriced, true, "Quartz has no price");
	await eventually(async () => !(await pi.sessions()).some((name) => name.startsWith("Council")));
});

it("goes on without who fails or is too slow, says why, and asks one of them again when told to", async () => {
	const council = await pi.council({
		members: ["larch", "heron", "quartz", "tide"].map((id) => ({ model: pi.model(id), role: "" })),
		chair: { kind: "member", member: 1 },
		rounds: 2,
		waitSeconds: 2,
	});
	await pi.say([
		{ model: "larch", ms: 30_000 },
		{ model: "quartz", error: "over capacity" },
		{ model: "heron", when: "## DISPUTED", answer: SUMMARY },
	]);
	const discussion = await pi.put(council, "Which one?");
	const turn = await pi.ended(council, discussion);
	assert.equal(turn.state, "done", turn.detail);
	const why = (member: number) => {
		const all = turn.answers.filter((answer) => answer.member === member);
		return all.map(({ round, state, why, detail }) => [round, state, why, detail]);
	};
	assert.deepEqual(why(0), [[1, "failed", "slow", ""]]);
	assert.deepEqual(why(2), [[1, "failed", "error", "over capacity"]]);
	assert.deepEqual(
		why(1).map(([round, state]) => [round, state]),
		[
			[1, "done"],
			[2, "done"],
		],
	);
	assert.equal((await pi.calls("ended")).filter(({ model }) => model === "larch").length, 1, "its call was ended");
	const summed = (await pi.calls()).at(-1)!;
	assert.ok(summed.prompt.includes("Member A gave no answer.") && summed.prompt.includes("Member C gave no answer."));

	await pi.say([{ model: "heron", when: "## DISPUTED", answer: SUMMARY.replace("one", "two") }]);
	const made = (await pi.calls()).length;
	await pi.on(council, (held, ctx) => held.resume!({ discussion, member: 2 }, ctx));
	const again = await pi.ended(council, discussion);
	const now = (await pi.calls()).slice(made);
	assert.deepEqual(
		now.map(({ model }) => model),
		["quartz", "quartz", "heron"],
		"its two rounds and the summary",
	);
	assert.ok(!now[0]!.prompt.includes("The other members said"), "it answers the first round blind, too");
	assert.equal(again.outcome!.answer, "Start with two service.");
	assert.deepEqual(
		again.answers.filter(({ member }) => member === 0).map(({ state }) => state),
		["failed"],
	);
	await assert.rejects(pi.on(council, (held, ctx) => held.resume!({ discussion, member: 1 }, ctx)));
});

it("ends without a summary when fewer than two answer", async () => {
	const council = await pi.council({ members: ["larch", "heron"].map((id) => ({ model: pi.model(id), role: "" })) });
	await pi.say([{ model: "larch", error: "no" }]);
	const discussion = await pi.put(council, "Alone?");
	const turn = await pi.ended(council, discussion);
	assert.deepEqual([turn.state, turn.why, turn.outcome], ["failed", "tooFew", null]);
	assert.equal((await pi.calls()).length, 2);
	await pi.say([{ model: "tide", answer: SUMMARY }]);
	await pi.on(council, (held, ctx) => held.resume!({ discussion }, ctx));
	assert.equal((await pi.ended(council, discussion)).state, "done");
	assert.equal(
		(await pi.calls()).filter(({ model }) => model === "heron").length,
		2,
		"what it said isn't asked again",
	);
});

it("ends every call at Stop and makes no other", async () => {
	const council = await pi.council();
	await pi.say([{ model: "quartz", answer: "Done already." }, { ms: 60_000 }]);
	const discussion = await pi.put(council, "Long?");
	await pi.until(council, discussion, ({ answers }) => answers.some(({ state }) => state === "done"));
	await eventually(async () => (await pi.calls()).length === 3);
	await pi.on(council, (held, ctx) => held.stop!({ discussion }, ctx));
	const turn = (await pi.turns(council, discussion)).at(-1)!;
	assert.equal(turn.state, "stopped");
	assert.deepEqual(
		turn.answers.map(({ member }) => member),
		[2],
	);
	await eventually(async () => (await pi.calls("ended")).length === 2);
	await new Promise((done) => setTimeout(done, 300));
	assert.equal((await pi.calls()).length, 3);
	assert.equal(callsLeft(turn), 6);
	assert.ok(!(await pi.sessions()).some((name) => name.startsWith("Council")), "its session is gone");
});

it("knows in a follow-up what was said, and keeps both", async () => {
	const council = await pi.council({ rounds: 1 });
	await pi.say([
		{ model: "tide", answer: SUMMARY },
		{ model: "larch", answer: "POSITION: Keep it whole." },
	]);
	const discussion = await pi.put(council, "One service or many?");
	await pi.ended(council, discussion);
	const made = (await pi.calls()).length;
	await assert.rejects(pi.put(council, "Later?", { discussion: "not-there" }));
	await pi.put(council, "And with a second team?", { discussion });
	await pi.until(council, discussion, ({ turn, state }) => turn === 2 && state === "done");
	const next = (await pi.calls()).slice(made);
	assert.equal(next.length, 4);
	for (const { prompt } of next) {
		assert.ok(prompt.includes("One service or many?") && prompt.includes("Start with one service."));
		assert.ok(prompt.includes("When to split: A says never") && prompt.includes("Keep it whole."));
		assert.ok(prompt.includes("And with a second team?"));
	}
	const { rows } = await pi.on(council, (held, ctx) => held.discussions!({}, ctx));
	assert.deepEqual(
		rows.map(({ title, turns }) => [title, turns]),
		[["One service or many?", 2]],
	);
	await pi.on(council, (held, ctx) => held.remove!({ discussion }, ctx));
	assert.deepEqual((await pi.on(council, (held, ctx) => held.discussions!({}, ctx))).rows, []);
	await assert.rejects(pi.turns(council, discussion));
});

it("runs only so many discussions at once", async () => {
	const council = await pi.council();
	await pi.say([{ ms: 60_000 }]);
	const under = [];
	for (const question of ["1", "2", "3"]) under.push(await pi.put(council, question));
	await assert.rejects(pi.put(council, "4"), /3 discussions are under way/);
	await assert.rejects(pi.put(council, "1b", { discussion: under[0] }));
	await Promise.all(under.map((discussion) => pi.on(council, (held, ctx) => held.stop!({ discussion }, ctx))));
});

it("refuses a question while a member's model can't be used there, before any call", async () => {
	const { asServer, root, owner, folder } = pi;
	const { makeThing, Things } = await import("@earendil-works/pi-roam/v1/server");
	const { ScriptedProvider } = await import("./models/contract.ts");
	const other = await asServer(
		async (ctx) =>
			(
				await makeThing(
					await ctx.get(Things, {}),
					ScriptedProvider,
					{ workspace: root, name: "Other", input: { folder }, by: { kind: "person", person: owner.person } },
					ctx,
				)
			).thing,
	);
	const council = await pi.council({
		members: [
			{ model: pi.model("larch"), role: "" },
			{ model: pi.model("heron", other as never), role: "" },
		],
	});
	const there = await pi.on(council, (held, ctx) => held.look!({}, ctx));
	assert.deepEqual(
		there.members.map((each) => [each.name, each.provider, each.there]),
		[
			["Larch 4", "Scripted", true],
			["Heron Pro", "Other", true],
		],
	);
	await pi.removeThing(other);
	const look = await pi.on(council, (held, ctx) => held.look!({}, ctx));
	assert.deepEqual(
		look.members.map((each) => each.there),
		[true, false],
	);
	await assert.rejects(pi.put(council, "Still?"), /can't be used here any more/);
	assert.equal((await pi.calls()).length, 0);
});

it("calls models of an endpoint with connection settings of its own", async () => {
	const http = createServer((request, response) => {
		request.resume().on("end", () => {
			const chunk = (delta: object, finish: string | null) =>
				`data: ${JSON.stringify({ id: "1", object: "chat.completion.chunk", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
			response.writeHead(200, { "content-type": "text/event-stream" });
			response.end(
				`${chunk({ role: "assistant", content: "POSITION: From the endpoint." }, null)}${chunk({}, "stop")}data: [DONE]\n\n`,
			);
		});
	});
	await new Promise<void>((done) => http.listen(0, "127.0.0.1", done));
	try {
		const baseUrl = `http://127.0.0.1:${(http.address() as AddressInfo).port}/v1`;
		const local = { baseUrl, api: "openai-completions", apiKey: "none", models: [{ id: "local" }] };
		await writeFile(join(pi.server().dataDir, "models.json"), JSON.stringify({ providers: { local } }));
		const from = await eventually(async () => (await pi.providerOf("local"))?.provider);
		const council = await pi.council({
			members: [
				{ model: pi.model("local", from), role: "" },
				{ model: pi.model("heron"), role: "" },
			],
			rounds: 1,
		});
		const turn = await pi.ended(council, await pi.put(council, "Local?"));
		assert.deepEqual(
			[turn.state, turn.answers[0]!.position],
			["done", "From the endpoint."],
			turn.answers[0]!.detail,
		);
	} finally {
		http.close();
	}
});

it("lets no model in that keeps tools of its own", async () => {
	const { provider, model } = await pi.withTools();
	const council = await pi.council({
		members: [
			{ model: pi.model("larch"), role: "" },
			{ model: pi.model(model, provider), role: "" },
		],
	});
	const look = await pi.on(council, (held, ctx) => held.look!({}, ctx));
	assert.deepEqual(
		look.members.map(({ there }) => there),
		[true, false],
	);
	await assert.rejects(pi.put(council, "With tools?"), /can't be used here/);
	assert.equal((await pi.calls()).length, 0);
});

it("leaves no session behind when stopped before the models are ready", async () => {
	const council = await pi.council();
	const discussion = await pi.put(council, "Never mind");
	await pi.on(council, (held, ctx) => held.stop!({ discussion }, ctx));
	assert.equal((await pi.turns(council, discussion))[0]!.state, "stopped");
	assert.ok(!(await pi.sessions()).some((name) => name.startsWith("Council")));
	assert.equal((await pi.calls()).length, 0);
});

it("shows another person nothing, and one it is shared with only what their role allows", async () => {
	const council = await pi.council({ rounds: 1 });
	const discussion = await pi.put(council, "Private?");
	await pi.ended(council, discussion);
	const stranger = await pi.person("Mia", await pi.place("Elsewhere"), "editor");
	const viewer = await pi.person("Leo", pi.root, "viewer");
	const reads = (who: typeof stranger) =>
		Promise.race([
			pi.on(council, (held, ctx) => held.discussion!({ discussion }, ctx), who),
			new Promise<never>((_, fail) => setTimeout(() => fail(new Error("no answer")), 5_000)),
		]);
	await assert.rejects(reads(stranger));
	assert.equal((await reads(viewer)).turns.length, 1);
	const may = await pi.on(council, async (held) => [held.put, held.stop, held.set, held.remove].map(Boolean), viewer);
	assert.deepEqual(may, [false, false, false, false]);
	// Nor does another council of the same person answer for it.
	await assert.rejects(pi.turns(await pi.council(), discussion));
});

it("lets an agent put a question and gives it the outcome with a link", async () => {
	await pi.say([
		{ model: "tide", answer: SUMMARY },
		{ model: "heron", ms: 300 },
	]);
	const council = await pi.council({ rounds: 1 });
	const call = `await tools.edgardo__council__council__ask({ council: ${JSON.stringify(council)}, question: "Which?", material: "Two ways." })`;
	const session = await pi.session([script(`return JSON.stringify(${call})`), "Told."]);
	await pi.talk(session, "Ask my council");
	const { rows } = await pi.on(council, (held, ctx) => held.discussions!({}, ctx));
	assert.equal(rows.length, 1);
	const [turn] = await pi.turns(council, rows[0]!.discussion);
	assert.deepEqual([turn!.state, turn!.byAgent, turn!.material], ["done", true, "Two ways."]);
	const told = await pi.transcript(session);
	assert.ok(told.includes("Start with one service.") && told.includes("What stays disputed"));
	assert.ok(told.includes(`/t/${council}/-/${rows[0]!.discussion}`));
	assert.ok(told.includes("Member A: Larch 4"));
});

it("says on its row that it discusses, until the question ends, also after a restart", async () => {
	const council = await pi.council();
	const shown = () =>
		pi.asServer(async (ctx) => (await (await ctx.get(Things, {})).factsOf({ rows: [council] }, ctx))[0]?.attention);
	const says = (attention: string) => eventually(async () => (await shown()) === attention);
	await pi.say([{ ms: 60_000 }]);
	const first = await pi.put(council, "Working?");
	await says("working");
	await pi.on(council, (held, ctx) => held.stop!({ discussion: first }, ctx));
	await says("none");
	await pi.put(council, "Across a restart?");
	await says("working");
	await pi.restart();
	await says("none");
});

const QUICK = [{ when: "## DISPUTED", answer: SUMMARY }, { answer: "POSITION: Quick." }];

it("is new for who has read less than its newest outcome, and not for who has read it or never did", async () => {
	const council = await pi.council({ rounds: 1 });
	const bo = await pi.person("Bo", pi.root, "participant");
	const cy = await pi.person("Cy", pi.root, "viewer");
	await pi.say(QUICK);
	const first = await pi.put(council, "First?");
	const ended = (await pi.ended(council, first)).endedAt;
	const row = async (who?: Parameters<TestPi["listed"]>[0]) =>
		(await pi.listed(who)).find(({ row }) => row === council)!;
	await eventually(async () => (await row()).summary?.answeredAt === ended);
	assert.deepEqual(
		Object.keys((await row()).summary!),
		["answeredAt"],
		"nothing else is shown to all who see the row",
	);
	// Nobody has marked it: new for none.
	assert.deepEqual([isNew(await row()), isNew(await row(bo))], [false, false]);
	await pi.read(council, ASKED, bo);
	await pi.read(council, ended);
	await pi.read(council, ASKED, cy);
	assert.deepEqual([isNew(await row()), isNew(await row(bo)), isNew(await row(cy))], [false, true, true]);
	const second = await pi.put(council, "Second?");
	const later = (await pi.ended(council, second)).endedAt;
	await eventually(async () => isNew(await row()));
	// Without its newest discussion, the one before is the newest again, and that one was read.
	await pi.on(council, (held, ctx) => held.remove!({ discussion: second }, ctx));
	await eventually(async () => (await row()).summary?.answeredAt === ended);
	assert.ok(later > ended);
	assert.equal(isNew(await row()), false);
	assert.deepEqual(pi.server().errors, []);
});

it("opens what 0.1.1 stored as it was, says nothing new of it, and leaves a Pi that 0.1.1 starts on", async () => {
	const old = await testPi({ before: true });
	try {
		await old.say(QUICK);
		const council = await old.council({ rounds: 1 });
		const discussion = await old.put(council, "From before?");
		const turn = await old.ended(council, discussion);
		assert.equal((await old.listed())[0]!.summary, null);

		await old.restartAs("now");
		assert.deepEqual(await old.turns(council, discussion), [turn]);
		await eventually(async () => (await old.listed())[0]!.summary?.answeredAt === turn.endedAt);
		assert.equal(isNew((await old.listed())[0]!), false);
		await old.read(council, turn.endedAt);

		await old.restartAs("before");
		assert.deepEqual(await old.turns(council, discussion), [turn]);
		const next = await old.put(council, "And after going back?");
		assert.equal((await old.ended(council, next)).state, "done");
		assert.deepEqual(old.server().errors, []);

		await old.restartAs("now");
		await eventually(async () => isNew((await old.listed())[0]!));
		assert.deepEqual(old.server().errors, []);
	} finally {
		await old.close();
	}
});

it("ends a discussion whose council is deleted while it runs, and says nothing of it", async () => {
	const council = await pi.council();
	await pi.say([{ ms: 60_000 }]);
	await pi.put(council, "Deleted under way?");
	await eventually(async () => (await pi.calls()).length === 3);
	await pi.removeThing(council);
	await eventually(async () => (await pi.calls("ended")).length === 3);
	await eventually(async () => !(await pi.sessions()).some((name) => name.startsWith("Council")));
	await new Promise((done) => setTimeout(done, 500));
	assert.ok(!(await pi.listed()).some(({ row }) => row === council));
	assert.equal((await pi.calls()).length, 3);
	assert.deepEqual(pi.server().errors, []);
});

it("marks what a restart cut off as interrupted, calls nobody by itself, and goes on when told to", async () => {
	const council = await pi.council();
	await pi.say([{ model: "quartz", answer: "Quick." }, { ms: 60_000 }]);
	const discussion = await pi.put(council, "Across a restart?");
	await pi.until(council, discussion, ({ answers }) => answers.some(({ state }) => state === "done"));
	await eventually(async () => (await pi.calls()).length === 3);
	await pi.restart();
	const turn = await pi.ended(council, discussion);
	assert.equal(turn.state, "interrupted");
	assert.deepEqual(
		turn.answers.map(({ member, state }) => [member, state]),
		[[2, "done"]],
	);
	await eventually(async () => !(await pi.sessions()).some((name) => name.startsWith("Council")));
	await new Promise((done) => setTimeout(done, 1_000));
	assert.equal((await pi.calls()).length, 3, "nothing is called by itself");
	await pi.say([{ model: "tide", answer: SUMMARY }]);
	await pi.on(council, (held, ctx) => held.resume!({ discussion }, ctx));
	assert.equal((await pi.ended(council, discussion)).state, "done");
	assert.equal((await pi.calls()).length, 3 + 2 + 3 + 1);
	assert.deepEqual(pi.server().errors, []);
});
