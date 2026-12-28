// What only Devin has: how its program is found and asked for its sign-in, its modes, the commands and answers that aren't
// given, its questions with fields, and a model without pictures. Its start is answered as the real one did
// (`fake-harness.mjs`, `devin`); no Devin is started.
import assert from "node:assert/strict";
import { mkdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { Request, type RequestId, type SessionId, until, uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { launchHere, withLoginPath } from "../acp/launch.ts";
import { ask } from "../engine/here-server.ts";
import { HarnessNow } from "../engine/now.ts";
import { commandVariable, HARNESSES } from "../harnesses.ts";
import {
	agentOf,
	answers,
	as,
	asked,
	engines,
	errorsOf,
	eventually,
	file,
	folder,
	log,
	mainOf,
	makeSession,
	offered,
	owner,
	prompted,
	questionOf,
	reports,
	restart,
	root,
	said,
	script,
	send,
	sessionOn,
	settingsAs,
	spawning,
	stepsOf,
	t,
	thisDevice,
	tool,
	viewOf,
} from "./engine-pi.ts";

const on = (model = "devin") => ({ provider: engines, model: ids.model(model), thinking: "off" as const });
const modes = async () => (await log()).flatMap(({ set }) => (set?.startsWith("mode=") ? [set.slice(5)] : []));
const prompts = async () => (await log()).filter(({ method }) => method === "session/prompt").length;
const steer = (session: SessionId, ...parts: unknown[]) =>
	as(owner, async (ctx) =>
		withTicks(await mainOf(session, ctx), "send")!.submit(
			{ parts: parts as string[], whenBusy: "steer", requestId: uuidv7() },
			ctx,
		),
	);

/** A program `name` in `at` that runs `text`. */
async function program(at: string, name: string, text: string): Promise<string> {
	await mkdir(at, { recursive: true });
	await writeFile(join(at, name), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
	return join(at, name);
}

it("finds the program on the PATH, never one inside a desktop app, and knows whether it is signed in", async () => {
	const { PATH, SHELL, HOME, WINDSURF_API_KEY } = process.env;
	delete process.env[commandVariable("devin")];
	delete process.env.WINDSURF_API_KEY;
	const is = async (bin: string) => {
		process.env.PATH = `${bin}:/usr/bin:/bin`;
		return (await ask(launchHere, folder)).find(({ harness }) => harness === "devin")?.is;
	};
	const status = (text: string, exit = 0) =>
		`[ "$1 $2" = "auth status" ] && { echo "${text}"; exit ${exit}; }; echo "ran $*"`;
	try {
		// Another home and shell: the person's own programs aren't found here.
		process.env.SHELL = "/bin/sh";
		process.env.HOME = folder;
		const app = await program(join(folder, "Devin.app/Contents/bin"), "devin", status("Logged in"));
		const linked = join(folder, "linked");
		await mkdir(linked);
		await symlink(app, join(linked, "devin"));
		assert.equal(await is(linked), "missing");
		assert.equal(await runs(linked), "", "not the app's");
		const good = join(folder, "good");
		const real = await program(join(folder, "versions/3"), "devin", status("Logged in (via Devin)."));
		await mkdir(good);
		await symlink("../versions/3/devin", join(good, "devin"));
		assert.equal(await is(good), "ready");
		assert.equal(await is(`${linked}:${good}`), "ready", "the next one on the PATH");
		assert.equal((await runs(`${linked}:${good}`)).trim(), "ran acp --process-model in-process");
		await writeFile(real, `#!/bin/sh\n${status("Not logged in.")}\n`);
		assert.equal(await is(good), "signedOut", "though it exits well");
		await writeFile(real, `#!/bin/sh\n${status("no", 1)}\n`);
		assert.equal(await is(good), "signedOut");
		process.env.WINDSURF_API_KEY = "made-up";
		assert.equal(await is(good), "ready", "a key in its variable");
	} finally {
		Object.assign(process.env, { PATH, SHELL, HOME });
		if (WINDSURF_API_KEY === undefined) delete process.env.WINDSURF_API_KEY;
		else process.env.WINDSURF_API_KEY = WINDSURF_API_KEY;
	}

	/** What the command that starts it prints with `bin` on the PATH. */
	async function runs(bin: string): Promise<string> {
		process.env.PATH = `${bin}:/usr/bin:/bin`;
		let printed = "";
		const { command, notInApp } = HARNESSES.devin;
		const pipe = await launchHere(withLoginPath(command, notInApp), folder, {
			stdout: (bytes) => {
				printed += new TextDecoder().decode(bytes);
			},
			stderr: () => {},
		});
		await pipe.exited;
		return printed;
	}
});

it("starts in the mode that asks most, tells that it changes files unasked, and only a person starts it", async () => {
	const session = await sessionOn([spawning([{ name: "dev", harness: "devin", task: "hi" }]), "Started.", "Noted."]);
	await send(session, "Go.");
	await eventually(async () => (await reports(session)).length === 1);
	assert.match((await reports(session))[0]!, /Devin changes files without asking, so an agent can't start it/);
	assert.deepEqual(await log(), []);

	const own = await makeSession(on());
	await send(own, "hello");
	await said(own, "heard: hello");
	assert.deepEqual(await modes(), ["accept-edits"]);
	await eventually(async () => (await models()).length === 3);
	assert.deepEqual(
		(await models()).map(({ model, name, reasoning }) => [String(model), name, reasoning]),
		[
			["devin", "Devin, its own agent (changes files unasked)", false],
			["devin/swe-1-6-slow", "Devin, its own agent (changes files unasked): SWE-1.6 Slow", false],
			["devin/swe-2-flash-medium", "Devin, its own agent (changes files unasked): SWE-2 Flash Medium", false],
		],
	);
	// Its commands, without those that sign in or out, go to its cloud, or lift its mode.
	const { commands, mode, steers } = await now(own);
	assert.deepEqual(
		commands.map(({ name }) => name),
		["status", "plan", "code", "context", "mcp"],
	);
	assert.deepEqual([mode, steers], ["Code", "no"]);

	await settingsAs(owner, (held, ctx) => held.rules!.setAsks({ harness: "devin", asks: false }, ctx));
	const again = await sessionOn([spawning([{ name: "dev", harness: "devin", task: "hi" }]), "Started.", "Noted."]);
	await send(again, "Go.");
	await eventually(async () => (await reports(again)).length === 1);
	assert.match((await reports(again))[0]!, /^dev answered: heard: Another agent gives you the task/);
});

const models = async () =>
	(await offered(root)).flatMap((row) => row.models).filter(({ model }) => String(model).startsWith("devin"));
const now = (session: SessionId) =>
	as(owner, async (ctx) => {
		const { main } = await agentOf(session, ctx);
		const conversation = (await until(main, (key) => key !== null, ctx))!;
		const held = withTicks(await ctx.get(HarnessNow, { session, conversation }), "read")!;
		return until(held.now, ({ commands }) => commands.length > 0, within("what it told", ctx));
	});

it("shows the use of its context as it tells it, and no cost", async () => {
	const session = await makeSession(on());
	await send(session, "one");
	await said(session, "heard: one");
	const usage = async () =>
		(await viewOf(session)).entries.flatMap(({ model }) =>
			(model ?? []).flatMap((one) => (one.role === "assistant" ? [one.usage] : [])),
		);
	assert.deepEqual(
		(await usage()).map(({ totalTokens, cost }) => [totalTokens, cost.total]),
		[[31_889, 0]],
	);
	await eventually(
		async () => (await models()).find(({ model }) => String(model) === "devin")?.contextWindow === 262_144,
	);
});

it("goes on in its own session after a restart, without saying again what was said", async () => {
	const session = await makeSession(on());
	await send(session, "one");
	await said(session, "heard: one");
	await restart();
	await send(session, "two");
	await said(session, "heard: two");
	assert.deepEqual(answers(await viewOf(session)), ["heard: one", "heard: two"]);
	const opened = (await log()).flatMap(({ method }) => (/^session\/(new|load|resume)$/.test(method) ? [method] : []));
	assert.deepEqual(opened, ["session/new", "session/load"]);
});

it("isn't given a command that signs out, goes to its cloud or lifts its mode, and works on meanwhile", async () => {
	const session = await makeSession(on());
	for (const command of ["/bypass do it all", "/LOGIN made-up", " /handoff"]) {
		const before = errorsOf(await viewOf(session)).length;
		await send(session, command);
		await eventually(async () => errorsOf(await viewOf(session)).length > before);
	}
	assert.match(errorsOf(await viewOf(session))[0]!, /^\/bypass wasn't given to Devin: .*in a terminal/);
	assert.equal(await prompts(), 0);
	await send(session, "/plan the shop");
	await said(session, "heard: /plan the shop");
	await send(session, "read about /bypass first");
	await said(session, "heard: read about /bypass first");

	await send(session, script([{ tool: tool("Step", "go") }, { hold: file("on") }, { say: "All done." }]));
	await prompted(3);
	await steer(session, "/bypass");
	await writeFile(file("go"), "");
	await new Promise((resolve) => setTimeout(resolve, 800));
	await writeFile(file("on"), "");
	await eventually(async () => answers(await viewOf(session)).some((text) => text.endsWith("All done.")));
	assert.equal(await prompts(), 3, "its turn went on");
	assert.ok(!(await log()).some(({ method }) => method === "session/cancel"));
});

it("keeps a mode that does less, and leaves one that does more at once", async () => {
	const session = await makeSession(on());
	await send(session, script([{ mode: "plan" }, { say: "Planned." }]));
	await said(session, "Planned.");
	assert.deepEqual(await modes(), ["accept-edits"]);
	await send(session, script([{ mode: "bypass" }, { say: "Back." }]));
	await said(session, "Back.");
	await send(session, script([{ mode: "smart" }, { say: "Again." }]));
	await said(session, "Again.");
	assert.deepEqual(await modes(), ["accept-edits", "accept-edits", "accept-edits"]);
});

it("offers no answer that would do more than this once", async () => {
	const session = await makeSession(on());
	const once = (optionId: string, name: string) => ({ optionId, name, kind: "allow_once" });
	const options = [
		once("allow", "Allow"),
		once("session", "Allow for this session"),
		once("bypass_permissions", "Yes, switch to bypass mode"),
		once("edit", "Edit command"),
		{ optionId: "always", name: "Always allow `npm` commands", kind: "allow_always" },
		{ optionId: "deny", name: "Deny", kind: "reject_once" },
	];
	await send(session, script([{ ask: "npm test", options }]));
	const request = await asked();
	assert.deepEqual(
		(await questionOf(request)).options.map(({ id, allows }) => [id, allows]),
		[
			["allow", true],
			["deny", false],
		],
	);
	await reply(request, { option: "allow" });
	await eventually(async () => stepsOf(await viewOf(session)).length === 1);
	assert.deepEqual(stepsOf(await viewOf(session)), [["npm test", "answered allow", false]]);
});

const reply = (request: RequestId, answer: unknown) =>
	as(owner, async (ctx) => (await ctx.get(Request, { request })).answer!({ answer } as never, ctx));

const FORM = {
	type: "object",
	required: ["approach"],
	properties: {
		approach: {
			type: "string",
			title: "Which way?",
			oneOf: [
				{ const: "tabs", title: "Tabs" },
				{ const: "list", title: "One list" },
			],
		},
		pages: { type: "array", title: "Pages", items: { type: "string", enum: ["cart", "home"] } },
		count: { type: "integer", title: "How many?", default: 2 },
		tests: { type: "boolean", title: "Tests too?" },
		note: { type: "string", title: "Anything else?" },
	},
};

it("asks people what it asks with fields, and gives it their answers", async () => {
	const session = await makeSession(on());
	const form = (message: string) => script([{ fields: FORM, message }, { say: " Done." }]);
	await send(session, form("How shall I build it?"));
	const request = await asked();
	const input = (await questionOf(request)) as unknown as {
		title: string;
		fields: { id: string; kind: string; isNeeded: boolean; first: string[] }[];
	};
	assert.equal(input.title, "How shall I build it?");
	assert.deepEqual(
		input.fields.map(({ id, kind, isNeeded, first }) => [id, kind, isNeeded, first]),
		[
			["approach", "one", true, []],
			["pages", "many", false, []],
			["count", "number", false, ["2"]],
			["tests", "yes", false, []],
			["note", "text", false, []],
		],
	);
	const given = [
		{ id: "approach", values: ["list"] },
		{ id: "pages", values: ["cart", "home"] },
		{ id: "count", values: ["3"] },
		{ id: "tests", values: ["yes"] },
	];
	await reply(request, { isAnswered: true, given });
	const content = { approach: "list", pages: ["cart", "home"], count: 3, tests: true };
	await said(session, `form: ${JSON.stringify({ action: "accept", content })} Done.`);
	const [step] = stepsOf(await viewOf(session));
	assert.deepEqual(step, [
		"How shall I build it?",
		"Which way?: list\nPages: cart, home\nHow many?: 3\nTests too?: true",
		false,
	]);

	// Not answered, with a value it doesn't have, and stopped meanwhile.
	await send(session, form("Again?"));
	await reply(await asked(), { isAnswered: false, given: [] });
	await said(session, 'form: {"action":"decline"} Done.');
	await send(session, form("And now?"));
	await reply(await asked(), { isAnswered: true, given: [{ id: "approach", values: ["rockets"] }] });
	await eventually(async () => answers(await viewOf(session)).filter((text) => text.includes("decline")).length === 2);
	await send(session, form("Still?"));
	await asked();
	await as(owner, async (ctx) => withTicks(await mainOf(session, ctx), "stop")!.abort(ctx));
	await send(session, "after");
	await said(session, "heard: after");
});

it("tells only Devin that it may ask with fields", async () => {
	for (const model of ["codex", "devin"]) {
		const session = await makeSession(on(model));
		await send(session, "hello");
		await said(session, "heard: hello");
	}
	const lines = (await readFile(file("log"), "utf8")).trim().split("\n");
	const clients = lines.map((line) => JSON.parse(line)).filter(({ method }) => method === "initialize");
	assert.deepEqual(
		clients.map(({ args, client }) => [args[0] ?? "", client.elicitation]),
		[
			["", undefined],
			["devin", { form: {} }],
		],
	);
});

it("says that a model takes no pictures before it is given one, and gives them to one that does", async () => {
	const DOT = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
	await writeFile(file("dot.png"), Buffer.from(DOT, "base64"));
	const subject = { machine: await thisDevice(), path: file("dot.png") };
	const mention = { kind: "mention", type: "pi.files.file", subject, label: "dot.png" };
	const session = await makeSession(on());
	await steer(session, "Look at ", mention);
	await eventually(async () => errorsOf(await viewOf(session)).length === 1);
	assert.match(errorsOf(await viewOf(session))[0]!, /^Devin takes no pictures/);
	await send(session, "hello");
	await said(session, "heard: hello");
	await eventually(async () => (await models()).length === 3);
	const other = await makeSession(on("devin/swe-1-6-slow"));
	await steer(other, "Look at ", mention);
	await prompted(2);
	assert.deepEqual((await log()).findLast(({ method }) => method === "session/prompt")!.pictures, ["image/png"]);
	assert.deepEqual(t.errors, []);
});
