// What becomes of a session whose run is done: archived once where that is plainly right, and left everywhere else. On a
// real server with real session workers and a scripted model; nothing here may ever delete a session.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type SessionId,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionPresence } from "@earendil-works/pi-roam/v1/sessions";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import type { AutomationId, RunRow } from "../own.ts";
import { eventually, fresh, script, type TestPi, testPi, wake } from "./pi.ts";

let pi: TestPi;
/** What a case makes fail on purpose. */
let expected: RegExp | undefined;
beforeEach(async () => {
	pi = await testPi();
	expected = undefined;
});
afterEach(async () => {
	const errors = [...pi.server().errors].map(
		(error) => JSON.stringify(error) + String((error as { error?: unknown }).error),
	);
	await pi.close();
	assert.deepEqual(
		errors.filter((error) => expected?.test(error) !== true),
		[],
	);
});

/** `true`: archived, `false`: there, `undefined`: deleted. */
const archivedNow = (session: SessionId) =>
	pi.asServer(async (ctx) => {
		const things = await ctx.get(Things, {});
		return (await things.archivedOf({ workspaces: [session as unknown as WorkspaceId] }, ctx))[0]?.archived;
	});
const make = (more: object = {}) => pi.make({ target: fresh(pi.place), archive: true, ...more });
const newest = async (id: AutomationId, who = pi.owner): Promise<RunRow> => (await pi.runs(id, who))[0]!;
/** Its newest run once it is known what becomes of its session. */
const tidied = (id: AutomationId, who = pi.owner) =>
	eventually("what becomes of the session", async () => {
		const run = await newest(id, who);
		return (run.tidy === "archived" || run.tidy === "left") && run;
	});
const leaves = async (id: AutomationId, left: RunRow["left"]) => {
	const run = await tidied(id);
	assert.deepEqual([run.state, run.tidy, run.left, run.away], ["done", "left", left, null]);
	assert.equal(await archivedNow(run.session!), false);
	return run;
};
/** Long enough for an archive that shouldn't come. */
const rest = () => new Promise((done) => setTimeout(done, 6_000));

it("archives the session of a done run, keeps its result to read, and leaves one that was restored", async () => {
	await pi.defaults(["All sent."]);
	const id = await make();
	await pi.runNow(id);
	const run = await tidied(id);
	assert.deepEqual([run.state, run.tidy, run.answer, run.model], ["done", "archived", "All sent.", "faux-1"]);
	assert.equal(run.away, pi.place);
	assert.equal(await archivedNow(run.session!), true);
	assert.equal((await pi.row(id)).last!.answer, "All sent.");
	await pi.archive(run.session!, false);
	const restored = await newest(id);
	assert.deepEqual([restored.away, restored.session], [null, run.session]);
	await pi.restart();
	await rest();
	assert.equal(await archivedNow(run.session!), false);
	assert.match(await pi.transcript(run.session!), /All sent\./);
	// The next run's session is another.
	await pi.runNow(id);
	await eventually(
		"the second",
		async () => (await pi.runs(id)).length === 2 && (await newest(id)).tidy === "archived",
	);
	assert.equal(await archivedNow(run.session!), false);
});

it("touches no session it didn't make, and none whose run failed, was stopped or waits for a person", async () => {
	const quick = await pi.model("Quick", ["All sent."]);
	const ask = `return await tools.pi__things__workspace__ask({ question: "Send it?" })`;
	const asks = await pi.model("Asks", [script(ask), "I asked."]);
	const slow = await pi.model("Slow", [callAnswer("bash", { command: "sleep 60" }), "Late."]);
	const on = (model: typeof quick | null) => ({ ...fresh(pi.place), model }) as ReturnType<typeof fresh>;
	const chosen = await make({ target: wake(await pi.makeSession("Mine", { model: quick })) });
	const failing = await make({ target: on(null) });
	const waiting = await make({ target: on(asks) });
	const stopped = await make({ target: on(slow) });
	for (const id of [chosen, failing, waiting, stopped]) await pi.runNow(id);
	await eventually("the slow one at work", async () => (await newest(stopped)).model !== "");
	await pi.onMine(pi.owner, async (mine, ctx) => mine.stop({ automation: stopped }, ctx));
	await eventually("the question", async () => (await newest(waiting)).state === "waiting");
	await pi.ended(chosen);
	await pi.ended(failing);
	await rest();
	for (const [id, state] of [
		[chosen, "done"],
		[failing, "failed"],
		[waiting, "waiting"],
		[stopped, "stopped"],
	] as const) {
		const run = await newest(id);
		assert.deepEqual([run.state, run.tidy, await archivedNow(run.session!)], [state, "", false]);
	}
});

it("leaves a session whose answer ends with a question", async () => {
	await pi.defaults(["The draft is ready. Shall I send it?"]);
	const id = await make();
	await pi.runNow(id);
	await leaves(id, "asks");
});

it("leaves a session somebody wrote in after the run", async () => {
	await pi.defaults(["All sent.", "You're welcome."]);
	const id = await make();
	await pi.runNow(id);
	const { session } = await pi.ended(id);
	await pi.say(session!, "Thanks");
	const run = await leaves(id, "written");
	assert.equal(run.answer, "All sent.");
});

it("counts a run as going on while its subagents work, and ends with what it says after them", async () => {
	const model = await pi.model("Helper", [callAnswer("bash", { command: "sleep 6" }), "Found it."]);
	const helper = JSON.stringify({ name: "Helper", task: "Look", model });
	await pi.defaults([
		script(`return await tools.pi__subagents__tools__spawn(${helper})`),
		"I sent a helper.",
		"All found.",
	]);
	const id = await make();
	await pi.runNow(id);
	const run = await tidied(id);
	assert.deepEqual([run.state, run.answer, run.tidy], ["done", "All found.", "archived"]);
});

it("leaves a session whose agent opened a terminal, or whose subagent did", async () => {
	const open = script(`return await tools.pi__terminals__tools__open({ name: "work", command: "sleep 600" })`);
	await pi.defaults([open, "It runs."]);
	const id = await make();
	await pi.runNow(id);
	await leaves(id, "terminal");
	const model = await pi.model("Helper", [open, "Opened."]);
	const helper = JSON.stringify({ name: "Helper", task: "Open it", model, once: true });
	await pi.defaults([script(`return await tools.pi__subagents__tools__spawn(${helper})`), "My helper did it."]);
	const other = await make({ name: "Other" });
	await pi.runNow(other);
	await leaves(other, "terminal");
});

it("leaves a session another automation is to wake", async () => {
	await pi.defaults([callAnswer("bash", { command: "sleep 3" }), "All sent."]);
	const id = await make();
	await pi.runNow(id);
	const session = await eventually("its session", async () => (await newest(id)).session);
	await pi.make({ name: "Again", target: wake(session) });
	await leaves(id, "scheduled");
});

it("waits while somebody has the session open", async () => {
	await pi.defaults(["All sent."]);
	const id = await make();
	const reader = Promise.withResolvers<void>();
	await pi.runNow(id);
	const session = await eventually("its session", async () => (await newest(id)).session);
	const reading = pi.as(pi.owner, async (ctx) => {
		const here = await ctx.get(SessionPresence, { session });
		await until(here.count, (count) => count === 1, ctx);
		await reader.promise;
	});
	await pi.ended(id);
	await rest();
	assert.deepEqual([(await newest(id)).tidy, await archivedNow(session)], ["due", false]);
	reader.resolve();
	await reading;
	assert.equal((await tidied(id)).tidy, "archived");
});

it("leaves a session its person may not archive any more, and says so", async () => {
	await pi.defaults(["All sent."]);
	const ben = await pi.person("Ben", pi.place);
	const id = await pi.make({ target: fresh(pi.place), archive: true }, ben);
	await pi.runNow(id, ben);
	await eventually("the end", async () => (await newest(id, ben)).state === "done");
	await pi.setRole(ben, pi.place, "participant");
	const run = await tidied(id, ben);
	assert.deepEqual([run.state, run.tidy, run.left], ["done", "left", "denied"]);
	assert.equal(await archivedNow(run.session!), false);
	assert.equal((await pi.row(id, ben)).paused, "", "it pauses nothing");
});

it("shows what an archived session said to nobody who lost its place", async () => {
	await pi.defaults(["All sent."]);
	const ben = await pi.person("Ben", pi.place);
	const id = await pi.make({ target: fresh(pi.place), archive: true }, ben);
	await pi.runNow(id, ben);
	assert.equal((await tidied(id, ben)).answer, "All sent.");
	await pi.setRole(ben, pi.place, "none");
	const run = await newest(id, ben);
	assert.deepEqual([run.session, run.answer, run.away], [null, "", null]);
});

it("keeps the run done and says so when Pi refuses the archive", async () => {
	expected = /was not archived|refused on purpose/;
	await pi.defaults(["All sent."]);
	const { host } = (await pi.server().host.registry(ServerRuntime, context)).value;
	const { root } = host;
	Object.assign(host, {
		root: (act: (ctx: object) => Promise<unknown>, at: never) =>
			root.call(
				host,
				((ctx: { get: (...args: unknown[]) => Promise<object> }) => {
					const { get } = ctx;
					Object.assign(ctx, {
						get: async (...args: unknown[]) => {
							const got = await get.apply(ctx, args);
							if (args[0] !== Workspace && (args[0] as { name: string }).name !== Workspace.name) return got;
							const refuse = async () => {
								throw new Error("refused on purpose");
							};
							return new Proxy(got, {
								get: (of, key) => (key === "archiveWorkspace" ? refuse : Reflect.get(of, key, of)),
							});
						},
					});
					return act(ctx);
				}) as never,
				at,
			),
	});
	const id = await make();
	await pi.runNow(id);
	const run = await tidied(id);
	Object.assign(host, { root });
	assert.deepEqual([run.state, run.tidy, run.left, run.answer], ["done", "left", "failed", "All sent."]);
	assert.equal(await archivedNow(run.session!), false);
});

it("tries it once, also when Pi stopped in the middle", async () => {
	await pi.defaults(["All sent."]);
	const cutOff = async (archived: boolean) => {
		const id = await make();
		await pi.runNow(id);
		const { run, session } = await pi.ended(id);
		assert.equal(await pi.store((store, ctx) => store.archiving({ run }, ctx)), true);
		assert.equal(await pi.store((store, ctx) => store.archiving({ run }, ctx)), false);
		if (archived) await pi.archive(session!, true);
		await pi.restart();
		return tidied(id);
	};
	const before = await cutOff(false);
	assert.deepEqual([before.tidy, before.left], ["left", "interrupted"]);
	assert.equal(await archivedNow(before.session!), false);
	const after = await cutOff(true);
	assert.deepEqual([after.tidy, after.answer, after.away], ["archived", "All sent.", pi.place]);
});

it("goes on after a restart with what was due", async () => {
	await pi.defaults(["All sent."]);
	const id = await make();
	await pi.runNow(id);
	await pi.ended(id);
	assert.equal((await newest(id)).tidy, "due");
	await pi.restart();
	assert.equal((await tidied(id)).tidy, "archived");
});

it("keeps the sessions of an automation that says so, also when that is said after the run", async () => {
	await pi.defaults(["All sent."]);
	const off = await make({ archive: false });
	const turned = await make();
	for (const id of [off, turned]) await pi.runNow(id);
	await pi.ended(turned);
	await pi.onMine(pi.owner, async (mine, ctx) => mine.change({ automation: turned, archive: false }, ctx));
	await pi.ended(off);
	await rest();
	for (const id of [off, turned]) {
		const run = await newest(id);
		assert.deepEqual([run.tidy, await archivedNow(run.session!)], ["", false]);
	}
});
